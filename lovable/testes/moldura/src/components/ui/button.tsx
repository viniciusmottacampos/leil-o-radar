import * as React from "react";
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link" | null; size?: "default" | "sm" | "lg" | "icon" | null; asChild?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>((p, ref) => <button ref={ref} {...p} />);
