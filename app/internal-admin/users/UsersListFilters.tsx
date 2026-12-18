"use client";

import Link from "next/link";
import { useState } from "react";
import { USER_ACTIVITY_FILTERS, type UserActivityFilterId } from "@/lib/internalAdmin/userActivityWindow";

export default function UsersListFilters({
  q,
  active,
}: {
  q: string;
  active: UserActivityFilterId;
}) {
  const [pending, setPending] = useState(false);

  return (
    <form
      method="get"
      action="/internal-admin/users"
      style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 24, alignItems: "flex-end" }}
      aria-busy={pending}
      onSubmit={(event) => {
        setPending(true);
        const form = event.currentTarget;
        const query = form.querySelector<HTMLInputElement>('input[name="q"]');
        if (query && !query.value.trim()) query.disabled = true;
        const period = form.querySelector<HTMLSelectElement>('select[name="active"]');
        if (period?.value === "all") period.disabled = true;
      }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
        Active in
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <select
            name="active"
            defaultValue={active}
            className="admin-article-select"
            aria-label="Active in"
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
          >
            {USER_ACTIVITY_FILTERS.map((filter) => (
              <option key={filter.id} value={filter.id}>
                {filter.label}
              </option>
            ))}
          </select>
          {pending ? (
            <span role="status" aria-live="polite" aria-label="Loading users" style={{ display: "inline-flex" }}>
              <span className="route-loading-spinner" style={{ width: 18, height: 18, borderWidth: 2 }} aria-hidden="true" />
            </span>
          ) : null}
        </span>
      </label>
      <label style={{ flex: "1 1 220px", minWidth: 180 }}>
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Email, name, or user id…"
          className="admin-article-input"
          style={{ width: "100%" }}
          aria-label="Search users"
        />
      </label>
      <button type="submit" className="admin-article-submit">
        Search
      </button>
      {q.trim() || active !== "all" ? (
        <Link href="/internal-admin/users" className="app-link" style={{ alignSelf: "center", fontSize: 14 }}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}
