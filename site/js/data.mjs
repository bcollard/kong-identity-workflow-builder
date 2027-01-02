/** @import { Caller, Idp, IdpId, VaultProvider, VaultTemplate, Who } from "./types.d.ts" */
/* ---------- reference data ---------- */
/** @type {Record<IdpId, Idp>} */
export const IDP = {
  ki:{label:"Kong Identity",ex:"Konnect auth server",issuer:"https://<sub>.us.identity.konghq.com/auth",user:null,app:"sub",groups:"groups",
      note:"Machine tokens (client_credentials). Group claims can be templated from client labels; principals live in the same Konnect region."},
  okta:{label:"Okta",ex:"Okta Workforce Identity · custom authorization server",issuer:"https://acme.okta.com/oauth2/aus1default",user:"sub",app:"sub",groups:"groups",
      note:"The groups claim needs a custom authorization server with a groups filter."},
  entra:{label:"Microsoft Entra ID",ex:"Entra ID v2.0 endpoint (Azure AD)",issuer:"https://login.microsoftonline.com/<tenant-id>/v2.0",user:"preferred_username",app:"azp",groups:"roles",
      note:"The groups claim carries object IDs, so map app roles to the roles claim and name groups after the roles."},
  keycloak:{label:"Keycloak",ex:"Keycloak · Red Hat build of Keycloak",issuer:"https://keycloak.example.com/realms/acme",user:"preferred_username",app:"azp",groups:"groups",
      note:"Add a group membership mapper with full path off, plus an audience mapper."},
  adfs:{label:"AD FS",ex:"Active Directory Federation Services 2016+",issuer:"https://adfs.example.com/adfs",user:"upn",app:"appid",groups:"group",
      note:"Add an issuance transform rule (Token-Groups, unqualified names → group). A single group arrives as a string, which the plugin accepts."}
};
/** @type {Record<Caller, Who>} */
export const WHO = {
  employees:{name:"alice",label:"Employee",sub:"Claude Code · web app",bu:"finance"},
  apps:{name:"invoice-bot",label:"Client app",sub:"service",bu:"finance"},
  agents:{name:"travel-planner",label:"AI agent",sub:"A2A client",bu:"travel"},
  portal:{name:"acme-partner-app",label:"Portal app",sub:"partner developer",bu:"partners"}
};
/** Token Vault provider templates (Kong Identity). auth: client = OAuth app you own, dcr = registered on first use, static = shared secret.
 *  @type {Record<VaultProvider, VaultTemplate>} */
export const VAULT = {
  "github":{label:"GitHub",tpl:"github",auth:"client",slug:"github"},
  "slack":{label:"Slack",tpl:"slack",auth:"client",slug:"slack"},
  "atlassian-rovo":{label:"Atlassian Rovo",tpl:"atlassian-rovo",auth:"dcr",slug:"atlassian"},
  "google":{label:"Google",tpl:"google",auth:"client",slug:"google"},
  "datadog":{label:"Datadog",tpl:"datadog",auth:"dcr",slug:"datadog"},
  "custom-oauth":{label:"Other OAuth service",tpl:"custom-oauth",auth:"custom",slug:"internal"},
  "static_secret":{label:"API key or token",tpl:"static_secret",auth:"static",slug:"internal"}};
/** @type {Partial<Record<IdpId, string>>} */
export const CLIENT_CLAIM = {okta:"cid",entra:"azp",keycloak:"azp",adfs:"appid"};   // claim naming the OAuth client in a user's token
