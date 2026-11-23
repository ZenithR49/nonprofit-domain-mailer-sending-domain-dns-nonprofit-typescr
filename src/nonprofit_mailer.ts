import { createServer } from "node:http";
import { z } from "zod";
import { InfraiClient, InfraiError } from "./infrai_client.js";
import { NonprofitDeliveryService } from "./delivery_service.js";

const domainBodySchema = z.object({ domain: z.string().min(3) });
const mailBodySchema = z.object({ from: z.string().email(), message: z.unknown() });

const apiKey = process.env.INFRAI_API_KEY;
if (!apiKey) throw new Error("Set INFRAI_API_KEY before starting the service");

const delivery = new NonprofitDeliveryService(new InfraiClient(apiKey));
const port = Number(process.env.PORT ?? 3000);

async function readJson(request: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  try {
    if (request.method === "POST" && request.url === "/sending-domain") {
      const { domain } = domainBodySchema.parse(await readJson(request));
      response.end(JSON.stringify(await delivery.prepareSendingDomain(domain)));
      return;
    }
    if (request.method === "POST" && request.url === "/deliveries") {
      const body = mailBodySchema.parse(await readJson(request));
      response.end(JSON.stringify(await delivery.send(body.from, body.message)));
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: "Route not found" }));
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.statusCode = 400;
      response.end(JSON.stringify({ error: "Invalid request", issues: error.issues }));
      return;
    }
    if (error instanceof InfraiError) {
      response.statusCode = error.status >= 400 && error.status < 500 ? error.status : 502;
      response.end(JSON.stringify({ error: error.code, details: error.details }));
      return;
    }
    response.statusCode = 500;
    response.end(JSON.stringify({ error: "Unexpected service error" }));
  }
}).listen(port, () => console.log(`Nonprofit mailer listening on http://localhost:${port}`));
