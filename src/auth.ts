import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { authorizeSignIn } from "@/server/auth/authorize-sign-in";
import { clientIp } from "@/server/auth/client-ip";
import { TOO_MANY_ATTEMPTS } from "@/lib/sign-in-codes";

// Reaches the sign-in page as `result.code`, so it can tell "wait" apart from "wrong password".
class TooManyAttempts extends CredentialsSignin {
  code = TOO_MANY_ATTEMPTS;
}

const THIRTY_DAYS_IN_SECONDS = 30 * 24 * 60 * 60;

export const { auth, signIn, signOut, handlers } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-mail", type: "text" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(credentials, request) {
        const outcome = await authorizeSignIn(prisma, credentials, clientIp(request.headers), new Date());
        if (outcome.status === "throttled") throw new TooManyAttempts();
        return outcome.status === "ok" ? outcome.user : null;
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
