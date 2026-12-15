import NextAuth, { type NextAuthConfig } from "next-auth";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { eq } from "drizzle-orm";
import { db, openDb, schema } from "@/lib/db";
import { isAdminEmail } from "@/lib/game/invite-code";

/**
 * 開発・E2E 用のテストログイン。名前だけでログインできるので、
 * AUTH_DEV_LOGIN=1 かつ Vercel と Cloudflare Workers 以外（ローカル・CI）でしか有効にしない。
 */
const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
export const devLoginEnabled = process.env.AUTH_DEV_LOGIN === "1" && process.env.VERCEL !== "1" && !onWorkers;

const providers: NextAuthConfig["providers"] = [Google, GitHub];
if (devLoginEnabled) {
  providers.push(
    Credentials({
      id: "dev",
      name: "テストログイン",
      credentials: { name: { label: "名前" } },
      async authorize(credentials) {
        const name = String(credentials?.name ?? "").trim();
        if (!/^[\w-]{1,32}$/.test(name)) return null;
        const email = `${name}@dev.local`;
        const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
        if (existing) return existing;
        const [created] = await db.insert(schema.users).values({ name, email, nickname: name }).returning();
        return created;
      },
    }),
  );
}

// DB はリクエストの環境（Workers のシークレット）から開くので、設定もリクエストごとに作る（アダプタは db の実体を要求する）
export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  adapter: DrizzleAdapter(openDb(), {
    usersTable: schema.users,
    accountsTable: schema.accounts,
    sessionsTable: schema.sessions,
    verificationTokensTable: schema.verificationTokens,
  }),
  // テストログイン（Credentials）と共通にするため JWT セッションにする
  session: { strategy: "jwt" },
  providers,
  pages: { signIn: "/login" },
  callbacks: {
    // 身内・管理者かどうかは招待コードの使用で変わるので、トークンに焼き込まず毎回 DB から読む
    async session({ session, token }) {
      if (!token.sub) return session;
      session.user.id = token.sub;
      const [u] = await db
        .select({ isInsider: schema.users.isInsider, email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.id, token.sub));
      session.user.isInsider = !!u?.isInsider;
      session.user.isAdmin = isAdminEmail(u?.email);
      return session;
    },
  },
}));
