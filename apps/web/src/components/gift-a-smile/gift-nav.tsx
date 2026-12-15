import { Link } from "@tanstack/react-router";

const SECTIONS = [
  { label: "Campaign", to: "/gift-a-smile" },
  { label: "Wishes", to: "/gift-a-smile/wishes" },
  { label: "Import", to: "/gift-a-smile/import" },
  { label: "Messages", to: "/gift-a-smile/messages" },
  { label: "Buying list", to: "/gift-a-smile/buying" },
  { label: "Handover", to: "/gift-a-smile/handover" },
  { label: "Fundraisers", to: "/gift-a-smile/fundraisers" },
  { label: "Companies", to: "/gift-a-smile/companies" },
  { label: "Needs attention", to: "/gift-a-smile/attention" },
] as const;

/** The Gift a Smile screens, as one row of links under each page's header. */
export function GiftNav() {
  return (
    <nav
      aria-label="Gift a Smile"
      className="no-scrollbar scroll-fade-x mt-4 flex gap-1 overflow-x-auto"
    >
      {SECTIONS.map((section) => (
        <Link
          activeOptions={{ exact: true }}
          activeProps={{
            className: "bg-sidebar-accent text-sidebar-accent-foreground",
          }}
          className="text-muted-foreground hover:bg-muted/60 inline-flex h-8 shrink-0 items-center rounded-md px-3 text-sm font-medium pointer-coarse:h-10"
          key={section.to}
          to={section.to}
        >
          {section.label}
        </Link>
      ))}
    </nav>
  );
}
