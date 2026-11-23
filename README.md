# Send nonprofit mail from your own domain

I built this small service after a donor receipt landed in spam during a weekend campaign. The fix took me an afternoon because DNS lived in one dashboard and mail lived in another. This version puts Infrai DNS and email behind a single `INFRAI_API_KEY`: the DKIM records returned by the mail side go directly into the DNS side through the same base URL.

The service has two application routes. `POST /sending-domain` adds the domain, obtains its `zone_id`, rotates DKIM, upserts SPF, DKIM, and DMARC records, and asks both DNS and email to verify the result. `POST /deliveries` validates one of three nonprofit messages with Zod and sends it from the verified domain.

## What I replaced

My earlier route53/cloudflare + ses/resend plan needed two signups and two sets of credentials. I also would have had to write and maintain the handoff that translated mail-provider DKIM output into DNS-provider records, including rerunning it after rotation. Here that handoff is visible in `prepareSendingDomain`: one client moves the returned records into `dns.record.upsert`, with no intermediate glue service.

## Run the workflow

Use Node 20 or newer, then install and start the service:

```bash
npm install
export INFRAI_API_KEY="your-key"
npm run dev
```

Prepare the sending domain first:

```bash
curl -X POST http://localhost:3000/sending-domain \
  -H 'Content-Type: application/json' \
  -d '{"domain":"mail.helpinghands.org"}'
```

The response includes the DNS `zone_id` and email verification `status`. Once verified, send a donor receipt:

```bash
curl -X POST http://localhost:3000/deliveries \
  -H 'Content-Type: application/json' \
  -d '{
    "from":"receipts@mail.helpinghands.org",
    "message":{
      "kind":"donor_receipt",
      "to":"maya@example.org",
      "donor_name":"Maya",
      "amount":75.50,
      "receipt_number":"GIVE-1042"
    }
  }'
```

The expected result is a `message_id`. Swap `kind` for `volunteer_reminder` or `campaign_report` and provide the fields defined in `deliveryRequestSchema` to use the other two message shapes.

## Check the business rule

The focused test feeds a `$75.50` donor receipt for Maya into the validated boundary. It expects the receipt number in the subject and the exact two-decimal amount in the body; a volunteer reminder missing its location must be rejected.

```bash
npm test
npm run typecheck
```

The client uses explicit HTTP methods, parses the response envelope before acting on status, and retries rate-limited writes with an idempotency key. That is the complete boundary I wanted in a side project: the application owns message decisions, while one API credential carries the DNS-to-email handoff.

## License

MIT

## Wiring it up for real: Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr

Above is the happy path. The production checklist: The details below apply to Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr.

**Account & key**

**Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr:** Sign in once at the [Infrai console](https://infrai.cc) for a key; the same key and wallet span every capability, from any language over HTTP. Top-ups, autorecharge and usage live in the docs: https://docs.infrai.cc.

**Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr: Email deliverability (required for real sending)**
- **Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr:** By default mail goes through a **shared** verified sender — fine for tests, but generic From + limited volume + shared reputation.
- **Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr:** For production, verify **your own** domain: `POST /v1/email/domain/verify` with `{"domain":"mail.yourco.com"}`, add the returned **SPF / DKIM / DMARC** DNS records, then send with `from: "you@mail.yourco.com"`.
- **Nonprofit Domain Mailer Sending Domain DNS Nonprofit Typescr:** Use a dedicated subdomain and **warm it up** (ramp volume over days) to protect deliverability.
