import { APP_CONFIG, getSiteUrl } from "../config/runtime.js";
import { callEdgeFunction } from "../lib/supabaseClient.js";

function emailFunctionName() {
  return APP_CONFIG.edgeFunctions.email || "app676-craftvoya-works-send-email";
}

function sitePayload() {
  return { siteUrl: getSiteUrl() };
}

export async function sendTeamInviteEmail(inviteId, inviteUrl) {
  return callEdgeFunction(emailFunctionName(), {
    type: "team_invite",
    inviteId,
    inviteUrl,
  });
}

export async function notifyCustomerMessage(messageId) {
  return callEdgeFunction(emailFunctionName(), {
    type: "customer_message",
    messageId,
    ...sitePayload(),
  });
}

export async function sendOfferEmail(offerId) {
  return callEdgeFunction(emailFunctionName(), {
    type: "offer_sent",
    offerId,
    ...sitePayload(),
  });
}

export async function sendContractEmail(contractId) {
  return callEdgeFunction(emailFunctionName(), {
    type: "contract_sent",
    contractId,
    ...sitePayload(),
  });
}
