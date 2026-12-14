import * as React from "react";
export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> { variant?: "default" | "secondary" | "destructive" | "outline" | null }
export function Badge(p: BadgeProps) { return <div {...p} />; }
