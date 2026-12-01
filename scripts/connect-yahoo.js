// One-time: prints a link that lets you sign in to Yahoo through Pipedream Connect.
// After you approve, copy the new account's ID (apn_...) from the Pipedream
// console's Accounts page into PIPEDREAM_ACCOUNT_ID in .env.
import { client, externalUserId } from "./pipedream.js";

const pd = client();
const { token } = await pd.tokens.create({ externalUserId: externalUserId() });
const url = `https://pipedream.com/_static/connect.html?token=${token}&connectLink=true&app=yahoo_fantasy_sports`;
console.log("Open this link in your browser (valid ~4 hours, single use):\n");
console.log(url);
console.log("\nThen find the account id (apn_...) under Accounts in the Pipedream console.");
