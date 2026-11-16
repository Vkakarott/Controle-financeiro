"use client";

import * as React from "react";
import { Moon as MoonIcon, Sun as SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import Button from "./Button";

export function ModeToggle() {
    // resolvedTheme, not theme: with "system" the first click must still flip what is on screen.
    const { resolvedTheme, setTheme } = useTheme();

    const toggleTheme = () => {
        setTheme(resolvedTheme === "dark" ? "light" : "dark");
    };

    return (
        <div className="flex w-full justify-end p-2">
            <Button onClick={toggleTheme} ariaLabel="Alternar tema claro/escuro" className="border border-[var(--text)] rounded-md p-2">
                <SunIcon className="h-[1.2rem] w-[1.2rem] transition-all dark:hidden" />
                <MoonIcon className="h-[1.2rem] w-[1.2rem] transition-all hidden dark:flex" />
            </Button>
        </div>
    );
}
