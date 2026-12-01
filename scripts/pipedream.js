// Shared Pipedream Connect client + a `get(path)` for Yahoo's Fantasy API.
// Credentials come from .env (never commit it). Node 20.6+ : run via `node --env-file=.env`.
import { PipedreamClient } from "@pipedream/sdk";

const need = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
};

export const externalUserId = () => process.env.PIPEDREAM_EXTERNAL_USER_ID || "me";

export function client() {
  return new PipedreamClient({
    projectEnvironment: process.env.PIPEDREAM_ENVIRONMENT || "production",
    projectId: need("PIPEDREAM_PROJECT_ID"),
    clientId: need("PIPEDREAM_CLIENT_ID"),
    clientSecret: need("PIPEDREAM_CLIENT_SECRET"),
  });
}

const BASE = "https://fantasysports.yahooapis.com/fantasy/v2";

/** Returns get(path) -> Yahoo JSON, sent through the Connect proxy with your Yahoo login. */
export function yahooGet(pd = client()) {
  const accountId = need("PIPEDREAM_ACCOUNT_ID");
  return async (path) =>
    pd.proxy.get({
      url: `${BASE}/${path}`,
      externalUserId: externalUserId(),
      accountId,
      params: { format: "json" },
    });
}
