import { createHash } from "node:crypto";
import { z } from "zod";
import { InfraiClient } from "./infrai_client.js";

const dnsRecordSchema = z.object({
  record_type: z.enum(["TXT", "CNAME", "MX", "A"]),
  name: z.string().min(1),
  content: z.string().min(1),
  ttl: z.number().int().positive().optional(),
  priority: z.number().int().optional()
});

const rotateResultSchema = z.object({
  records: z.array(dnsRecordSchema).min(1)
});

const zoneResultSchema = z.object({ zone_id: z.string().min(1) });
const verificationResultSchema = z.object({
  verification: z.object({ status: z.string() })
});
const sendResultSchema = z.object({ message_id: z.string().min(1) });

export const deliveryRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("donor_receipt"),
    to: z.string().email(),
    donor_name: z.string().min(1),
    amount: z.number().positive(),
    receipt_number: z.string().min(1)
  }),
  z.object({
    kind: z.literal("volunteer_reminder"),
    to: z.string().email(),
    volunteer_name: z.string().min(1),
    shift_starts_at: z.string().datetime(),
    location: z.string().min(1)
  }),
  z.object({
    kind: z.literal("campaign_report"),
    to: z.string().email(),
    campaign_name: z.string().min(1),
    donations: z.number().int().nonnegative(),
    total_raised: z.number().nonnegative()
  })
]);

export type DeliveryRequest = z.infer<typeof deliveryRequestSchema>;

export function composeMessage(input: DeliveryRequest): { subject: string; text: string } {
  if (input.kind === "donor_receipt") {
    return {
      subject: `Receipt ${input.receipt_number}`,
      text: `Hi ${input.donor_name}, we received your donation of $${input.amount.toFixed(2)}. Receipt: ${input.receipt_number}. Thank you.`
    };
  }
  if (input.kind === "volunteer_reminder") {
    return {
      subject: `Volunteer shift at ${input.location}`,
      text: `Hi ${input.volunteer_name}, your shift starts at ${input.shift_starts_at} at ${input.location}.`
    };
  }
  return {
    subject: `${input.campaign_name} campaign report`,
    text: `${input.campaign_name} received ${input.donations} donations and raised $${input.total_raised.toFixed(2)}.`
  };
}

function operationKey(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export class NonprofitDeliveryService {
  private readonly client: InfraiClient;

  constructor(client: InfraiClient) {
    this.client = client;
  }

  async prepareSendingDomain(domain: string): Promise<{ zone_id: string; status: string }> {
    const zone = zoneResultSchema.parse(await this.client.request({
      method: "POST",
      path: "/v1/dns/domain/add",
      body: { domain },
      idempotencyKey: operationKey(["domain", domain])
    }));

    const rotatePath = "/v1/email/domain/rotate_dkim/{domain}".replace(
      "{domain}",
      encodeURIComponent(domain)
    );
    const rotated = rotateResultSchema.parse(await this.client.request({
      method: "POST",
      path: rotatePath,
      body: {},
      idempotencyKey: operationKey(["dkim", domain])
    }));

    const records = [
      { record_type: "TXT" as const, name: "@", content: "v=spf1 include:infrai.cc ~all", ttl: 3600 },
      { record_type: "TXT" as const, name: "_dmarc", content: "v=DMARC1; p=quarantine", ttl: 3600 },
      ...rotated.records
    ];
    for (const record of records) {
      await this.client.request({
        method: "PUT",
        path: "/v1/dns/record/upsert",
        body: { zone_id: zone.zone_id, ...record },
        idempotencyKey: operationKey([zone.zone_id, record.record_type, record.name, record.content])
      });
    }

    await this.client.request({
      method: "POST",
      path: "/v1/dns/domain/verify",
      body: { domain },
      idempotencyKey: operationKey(["dns-verify", domain])
    });
    const verified = verificationResultSchema.parse(await this.client.request({
      method: "POST",
      path: "/v1/email/domain/verify",
      body: { domain },
      idempotencyKey: operationKey(["email-verify", domain])
    }));
    return { zone_id: zone.zone_id, status: verified.verification.status };
  }

  async send(from: string, rawInput: unknown): Promise<{ message_id: string }> {
    const input = deliveryRequestSchema.parse(rawInput);
    const message = composeMessage(input);
    return sendResultSchema.parse(await this.client.request({
      method: "POST",
      path: "/v1/email/send",
      body: { to: input.to, from, subject: message.subject, body: message.text },
      idempotencyKey: operationKey([input.kind, input.to, message.subject, message.text])
    })) as { message_id: string };
  }
}
