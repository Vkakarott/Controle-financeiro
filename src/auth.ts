import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { verifyCredentials } from "@/server/auth/verify-credentials";

const THIRTY_DAYS_IN_SECONDS = 30 * 24 * 60 * 60;

export const { auth, signIn, signOut, handlers } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-mail", type: "text" },
        password: { label: "Senha", type: "password" },
      },
      authorize: (credentials) => verifyCredentials(prisma, credentials),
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
