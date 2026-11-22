import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { authorizeSignIn, clientVisibleUser } from "@/server/auth/authorize-sign-in";
import { clientIp } from "@/server/auth/client-ip";
import { getEnv } from "@/server/env";

const THIRTY_DAYS_IN_SECONDS = 30 * 24 * 60 * 60;

export const { auth, signIn, signOut, handlers } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-mail", type: "text" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(credentials, request) {
        const ip = clientIp(request.headers, getEnv().TRUSTED_PROXY_HOPS);
        const outcome = await authorizeSignIn(prisma, credentials, ip, new Date());
        return clientVisibleUser(outcome);
      },
    }),
  ],
  pages: { signIn: "/signin" },
  session: { strategy: "jwt", maxAge: THIRTY_DAYS_IN_SECONDS },
  callbacks: {
    jwt({ token, user }) {
      if (user) token.id = user.id;
      return token;
    },
    session({ session, token }) {
      if (token.id) session.user.id = token.id as string;
      return session;
    },
  },
});
