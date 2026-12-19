export default function WrestlersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <main className="wrestlers-shell">{children}</main>;
}
