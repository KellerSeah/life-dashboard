import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Authentication, session-revocation, Data API and Storage tests against the
 * real Supabase project. Needs SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY
 * (.env.local) and SUPABASE_SECRET_KEY (.env.test.local, test-only) to create
 * and delete two throw-away users. No personal data is used.
 */
const URL_ = process.env.SUPABASE_URL;
const PUB = process.env.SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;
const enabled = !!(URL_ && PUB && SECRET);

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const anonClient = () => createClient(URL_!, PUB!, opts);

describe.skipIf(!enabled)("Supabase Auth, Data API & Storage (live project)", () => {
  let admin: SupabaseClient;
  const users: { id: string; email: string; password: string }[] = [];

  beforeAll(async () => {
    admin = createClient(URL_!, SECRET!, opts);
    for (const tag of ["a", "b"]) {
      const email = `sec-test-${tag}-${randomUUID()}@example.com`;
      const password = `${randomBytes(18).toString("base64url")}!Aa1`;
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      users.push({ id: data.user.id, email, password });
    }
  });

  afterAll(async () => {
    for (const u of users) {
      await admin.storage.from("attachments").remove([`${u.id}/sec-test.txt`]);
      await admin.auth.admin.deleteUser(u.id);
    }
  });

  const signIn = async (i: number) => {
    const c = anonClient();
    const { data, error } = await c.auth.signInWithPassword({ email: users[i].email, password: users[i].password });
    if (error) throw error;
    return { client: c, session: data.session! };
  };

  it("has public sign-up disabled", async () => {
    const { data, error } = await anonClient().auth.signUp({ email: `intruder-${randomUUID()}@example.com`, password: randomBytes(18).toString("base64url") });
    expect(error, "sign-up should be refused — disable it in Authentication → Sign In / Providers").not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("rejects invalid credentials without creating a session", async () => {
    const { data, error } = await anonClient().auth.signInWithPassword({ email: users[0].email, password: "wrong-password-123" });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("invalidates the session on logout (the old access token stops working)", async () => {
    const { client, session } = await signIn(0);
    expect((await client.auth.getUser(session.access_token)).data.user?.id).toBe(users[0].id);
    await client.auth.signOut({ scope: "local" });
    const after = await anonClient().auth.getUser(session.access_token);
    expect(after.data.user).toBeNull();
    // The refresh token is revoked too.
    const refreshed = await anonClient().auth.refreshSession({ refresh_token: session.refresh_token });
    expect(refreshed.data.session).toBeNull();
  });

  it("revokes every session on global sign-out", async () => {
    const one = await signIn(0);
    const two = await signIn(0);
    await one.client.auth.signOut({ scope: "global" });
    expect((await anonClient().auth.getUser(two.session.access_token)).data.user).toBeNull();
  });

  it("rejects a forged or tampered access token", async () => {
    const { session } = await signIn(0);
    const [h, p] = session.access_token.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: users[1].id })).toString("base64url");
    const { data } = await anonClient().auth.getUser(`${h}.${forgedPayload}.${session.access_token.split(".")[2]}`);
    expect(data.user).toBeNull();
  });

  it("returns no app data through the Data API, anonymously or as another user", async () => {
    const anon = await anonClient().from("tasks").select("*");
    expect(anon.data ?? []).toEqual([]);
    const { client } = await signIn(1);
    const asB = await client.from("tasks").select("*").eq("user_id", users[0].id);
    expect(asB.data ?? []).toEqual([]);
  });

  it("keeps the attachments bucket private and per-user", async () => {
    const a = await signIn(0);
    const b = await signIn(1);
    const own = await a.client.storage.from("attachments").upload(`${users[0].id}/sec-test.txt`, new Blob(["test"], { type: "text/plain" }), { upsert: true });
    expect(own.error).toBeNull();
    // Writing into someone else's folder is refused.
    const foreign = await a.client.storage.from("attachments").upload(`${users[1].id}/sec-test.txt`, new Blob(["x"], { type: "text/plain" }));
    expect(foreign.error).not.toBeNull();
    // Path traversal out of your folder is refused.
    const traversal = await a.client.storage.from("attachments").upload(`${users[0].id}/../${users[1].id}/evil.txt`, new Blob(["x"], { type: "text/plain" }));
    expect(traversal.error).not.toBeNull();
    // Another user and anonymous visitors can't read it.
    expect((await b.client.storage.from("attachments").download(`${users[0].id}/sec-test.txt`)).data).toBeNull();
    expect((await anonClient().storage.from("attachments").download(`${users[0].id}/sec-test.txt`)).data).toBeNull();
    // Public URLs don't work for a private bucket.
    const publicUrl = anonClient().storage.from("attachments").getPublicUrl(`${users[0].id}/sec-test.txt`).data.publicUrl;
    expect((await fetch(publicUrl)).ok).toBe(false);
    // Disallowed content types are rejected by the bucket.
    const html = await a.client.storage.from("attachments").upload(`${users[0].id}/x.html`, new Blob(["<script>"], { type: "text/html" }));
    expect(html.error).not.toBeNull();
  });
});
