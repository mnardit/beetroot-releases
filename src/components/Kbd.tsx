import "../styles/Kbd.css";

interface KbdProps {
  children: string;
  plain?: boolean;
  "aria-hidden"?: boolean;
}

export function Kbd({ children, plain, ...props }: KbdProps) {
  return (
    <kbd className={plain ? "kbd kbd--plain" : "kbd"} {...props}>
      {children}
    </kbd>
  );
}
