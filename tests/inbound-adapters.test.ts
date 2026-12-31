import { describe, expect, it } from 'bun:test'
import { parseInboundWebhookPayload, parseRawMimeEmail } from '../src/server/inbound-adapters'

describe('inbound webhook adapters', () => {
  it('parses generic ReMail JSON payloads', () => {
    const res = parseInboundWebhookPayload({
      to: 'User+Tag@Example.COM',
      from: 'noreply@github.com',
      subject: 'Code 123456',
      text: 'Your code is 123456',
      orderNo: 'RM20261230TEST',
      messageId: '<gen-123@example.com>',
    })
    expect(res.provider).toBe('generic')
    expect(res.toAddress).toBe('user+tag@example.com')
    expect(res.orderNo).toBe('RM20261230TEST')
    expect(res.externalMessageId).toBe('webhook:gen-123@example.com')
  })

  it('parses Resend email.received webhooks', () => {
    const res = parseInboundWebhookPayload({
      type: 'email.received',
      data: {
        email_id: 're_email_42',
        to: ['Alpha <alpha@mail.demo-relay.io>'.replace('Alpha <', '').replace('>', '')],
        from: 'auth@openai.com',
        subject: 'OpenAI code',
        html: '<p>Your code is <b>654321</b></p>',
      },
    })
    expect(res.provider).toBe('resend')
    expect(res.toAddress).toBe('alpha@mail.demo-relay.io')
    expect(res.bodyText).toContain('654321')
    expect(res.externalMessageId).toBe('resend:re_email_42')
  })

  it('parses Mailgun inbound webhooks', () => {
    const res = parseInboundWebhookPayload({
      recipient: 'qa@mail.demo-relay.io',
      sender: 'no-reply@discord.com',
      subject: 'Verify email',
      'body-plain': 'Verification code: 908172',
      'Message-Id': '<mg-99@mail.demo-relay.io>',
    })
    expect(res.provider).toBe('mailgun')
    expect(res.toAddress).toBe('qa@mail.demo-relay.io')
    expect(res.bodyText).toContain('908172')
    expect(res.externalMessageId).toBe('mailgun:mg-99@mail.demo-relay.io')
  })

  it('parses multipart raw RFC 5322 MIME emails (Cloudflare Email Routing)', () => {
    const raw = [
      'From: Security <noreply@example.com>',
      'To: Inbox Alias <alias@mail.demo-relay.io>',
      'Message-ID: <mime-abc-123@example.com>',
      'Subject: Your folded',
      ' verification code',
      'Content-Type: multipart/alternative; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Your one-time code is 314159.',
      '--b1',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Your one-time code is <strong>314159</strong>.</p>',
      '--b1--',
    ].join('\r\n')

    const parsed = parseRawMimeEmail(raw)
    expect(parsed.toAddress).toBe('alias@mail.demo-relay.io')
    expect(parsed.subject).toBe('Your folded verification code')
    expect(parsed.bodyText).toBe('Your one-time code is 314159.')
    expect(parsed.messageId).toBe('mime-abc-123@example.com')

    const normalized = parseInboundWebhookPayload({ raw, orderNo: 'RM999' })
    expect(normalized.provider).toBe('cloudflare_mime')
    expect(normalized.orderNo).toBe('RM999')
    expect(normalized.externalMessageId).toBe('mime:mime-abc-123@example.com')
  })
})
