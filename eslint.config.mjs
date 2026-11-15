import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      "react/no-unescaped-entities": "off",
    },
  },
  {
    // The domain layer must stay pure: no framework, database or app imports,
    // and no hidden clock. "Today" is always passed in as a parameter.
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/server/*",
                "@/app/*",
                "@/components/*",
                "@/generated/*",
                "@/lib/*",
                "@/mcp/*",
                "**/server/*",
                "**/generated/*",
                "@prisma/*",
                "next",
                "next/*",
                "next-auth",
                "next-auth/*",
                "react",
                "react-dom",
                "pg",
              ],
              message: "src/domain must stay pure: it cannot import framework, database or app code.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: "Do not read the clock in the domain layer; receive 'today' as a parameter.",
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: "Do not read the clock in the domain layer; receive 'today' as a parameter.",
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),
]);
