import { describe, expect, it } from 'bun:test'
import {
  constantTimeEqual,
  decryptSecret,
  encryptSecret,
  extractVerificationCode,
  generateApiKey,
  randomOtpCode,
  randomSuffix,
} from '../src/server/crypto'

describe('crypto helpers', () => {
  it('compares strings in constant time accurately', () => {
    expect(constantTimeEqual('secret-token-123', 'secret-token-123')).toBe(true)
    expect(constantTimeEqual('secret-token-123', 'secret-token-124')).toBe(false)
    expect(constantTimeEqual('short', 'much-longer-secret')).toBe(false)
  })

  it('encrypts and decrypts secrets with AES-256-GCM and detects tampering', () => {
    process.env.CREDENTIAL_ENCRYPTION_KEY = 'unit-test-encryption-key'
    const plaintext = 'refresh_token_abc123----app_password'
    const encrypted = encryptSecret(plaintext)
    expect(encrypted.startsWith('v1:')).toBe(true)
    expect(encrypted).not.toContain(plaintext)
    expect(decryptSecret(encrypted)).toBe(plaintext)

    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('00') ? '11' : '00')
    expect(() => decryptSecret(tampered)).toThrow()
  })

  it('requires encryption key in production mode', () => {
    const prevEnv = process.env.NODE_ENV
    const prevKey = process.env.CREDENTIAL_ENCRYPTION_KEY
    const prevSess = process.env.SESSION_SECRET
    try {
      process.env.NODE_ENV = 'production'
      delete process.env.CREDENTIAL_ENCRYPTION_KEY
      delete process.env.SESSION_SECRET
      expect(() => encryptSecret('secret')).toThrow()
    } finally {
      process.env.NODE_ENV = prevEnv
      if (prevKey !== undefined) process.env.CREDENTIAL_ENCRYPTION_KEY = prevKey
      if (prevSess !== undefined) process.env.SESSION_SECRET = prevSess
    }
  })

  it('generates API keys, random suffixes, and 6-digit OTPs', () => {
    const key = generateApiKey()
    expect(key.raw.startsWith('rm_live_')).toBe(true)
    expect(key.prefix).toBe(key.raw.slice(0, 16))
    expect(key.hash).toMatch(/^[0-9a-f]{64}$/)

    expect(randomSuffix(8)).toMatch(/^[a-z0-9]{8}$/)
    expect(randomOtpCode()).toMatch(/^\d{6}$/)
  })

  it('extracts verification codes for English, Chinese, and custom regexes', () => {
    expect(extractVerificationCode('Your OpenAI verification code is 482913', '')).toBe('482913')
    expect(extractVerificationCode('登录提醒', '您的验证码是 739-104，请在10分钟内输入。')).toBe('739-104')
    expect(extractVerificationCode('Google', 'Use G-518294 to verify', 'G-(\\d{6})')).toBe('518294')
    expect(extractVerificationCode('Newsletter', 'No numeric token here.')).toBeNull()
  })
})
