import * as React from "react";
const f = (Tag: "div" | "h3" | "p") => React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>((p, ref) => React.createElement(Tag, { ref, ...p }));
export const Card = f("div"), CardHeader = f("div"), CardTitle = f("h3"), CardDescription = f("p"), CardContent = f("div"), CardFooter = f("div");
