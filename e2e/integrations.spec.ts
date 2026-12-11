import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { buildFixture } from "./helpers/buildFixture";

let fixture: Awaited<ReturnType<typeof buildFixture>>;
test.beforeAll(async () => {
  test.setTimeout(60000);
  const file = (name: string) => JSON.stringify(path.join(process.cwd(), name).replaceAll("\\", "/"));
  fixture = await buildFixture("wallet-integrations-ui", `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {IntegrationsCard} from ${file("components/profile/IntegrationsCard.tsx")};
    import AuthorizePage from ${file("app/oauth/authorize/page.tsx")};
    createRoot(document.getElementById("root")).render(location.pathname === "/oauth/authorize" ? <AuthorizePage/> : <main className="max-w-3xl mx-auto p-4"><IntegrationsCard/></main>);
  `, { "@/context/AuthContext": `const user={uid:"alice",email:"alice@example.com",getIdToken:async()=>"firebase-test-token"};export const useAuth=()=>({user,loading:false});` });
});
async function mount(page: Page, pathname = "/profile") {
  await page.route("https://wallet.test/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/bundle.js") return route.fulfill({ body: fixture.bundle, contentType: "text/javascript; charset=utf-8" });
    if (url.pathname === "/app.css") return route.fulfill({ body: fixture.css, contentType: "text/css" });
    if (url.pathname.startsWith("/api/")) return route.fallback();
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>' });
  });
  await page.goto(`https://wallet.test${pathname}`);
}
test("chave com permissões explícitas, revogação e notas, no celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let active = false;
  const mutations: unknown[] = [];
  await page.route("**/api/integrations", async route => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer firebase-test-token");
    if (request.method() === "POST") {
      const body = request.postDataJSON(); mutations.push(body); active = true;
      return route.fulfill({ json: { token: "wlt_nova_chave_exibida_uma_vez" } });
    }
    if (request.method() === "DELETE") { active = false; return route.fulfill({ json: { revoked: true } }); }
    return route.fulfill({ json: { integrations: active ? [{ id: "conn-1", name: "Meu DOT", kind: "api_key", scopes: ["wallet:read", "wallet:write", "logs:write"], createdAt: "2026-12-10T12:00:00Z", expiresAt: "2030-12-10T12:00:00Z", revokedAt: null }] : [], audit: [], notes: [{ id: "note-1", title: "Preferência registrada", content: "Guardar R$ 200 por mês.", createdAt: "2026-12-10T12:00:00Z", integrationId: "conn-1" }] } });
  });
  await mount(page);
  await expect(page.getByRole("heading", { name: "Integrações com IA" })).toBeVisible();
  await expect(page.getByLabel("Servidor MCP", { exact: true })).toHaveValue("https://wallet.test/api/mcp");
  await expect(page.getByText("Guardar R$ 200 por mês.")).toBeVisible();
  await page.getByLabel("Nome da conexão").fill("Meu DOT");
  await page.getByLabel("Criar e editar lançamentos, metas e previsões").check();
  await page.getByLabel("Salvar notas e registros da IA").check();
  await page.getByRole("button", { name: "Gerar chave" }).click();
  await expect(page.getByLabel("Nova chave de acesso")).toHaveValue("wlt_nova_chave_exibida_uma_vez");
  expect(mutations[0]).toEqual({ name: "Meu DOT", scopes: ["wallet:read", "wallet:write", "logs:write"], expiresInDays: 90 });
  await page.getByRole("button", { name: "Já guardei" }).click();
  await expect(page.getByLabel("Nova chave de acesso")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revogar Meu DOT" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: path.join(fixture.directory, "integrations-mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "Revogar Meu DOT" }).click();
  await expect(page.getByRole("button", { name: "Revogar Meu DOT" })).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Acesso revogado.");
});
test("consentimento OAuth permite reduzir permissões antes de autorizar", async ({ page }) => {
  let approved: unknown;
  await page.route("**/api/oauth/authorize**", async route => {
    if (route.request().method() === "POST") {
      approved = route.request().postDataJSON();
      return route.fulfill({ json: { redirect: "https://wallet.test/connected" } });
    }
    return route.fulfill({ json: { clientName: "Meu DOT", redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect", scopes: ["wallet:read", "wallet:write", "logs:write"] } });
  });
  await mount(page, "/oauth/authorize?client_id=client-test&state=abc");
  await expect(page.getByRole("heading", { name: "Autorizar sua IA" })).toBeVisible();
  await expect(page.getByText("https://chatgpt.com")).toBeVisible();
  await page.getByLabel("Criar e editar lançamentos, metas e previsões").uncheck();
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect(page).toHaveURL("https://wallet.test/connected");
  expect(approved).toEqual({ client_id: "client-test", state: "abc", approvedScopes: ["wallet:read", "logs:write"], deny: false });
});
