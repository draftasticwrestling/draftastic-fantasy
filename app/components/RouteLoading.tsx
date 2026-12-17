type Props = {
  label: string;
};

export default function RouteLoading({ label }: Props) {
  return (
    <div className="route-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="route-loading-spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}
