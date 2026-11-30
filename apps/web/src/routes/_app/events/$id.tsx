import { Button } from "@pi-dash/design-system/components/ui/button";
import { env } from "@pi-dash/env/web";
import { queries } from "@pi-dash/zero/queries";
import type { EventInterest, User } from "@pi-dash/zero/schema";
import { useQuery } from "@rocicorp/zero/react";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import * as z from "zod";

import { ConsentQuestion } from "@/components/privacy/consent-question";
import { RecordNotFound } from "@/components/shared/not-found-state";
import { RecordDetailSkeleton } from "@/components/shared/page-skeleton";
import { EventDetail } from "@/components/teams/events/event-detail";
import type { EventRow } from "@/components/teams/events/events-table";
import { applyOccurrenceDate } from "@/components/teams/events/events-table-helpers";
import type { TeamDetailData } from "@/components/teams/team-detail";
import { useApp } from "@/context/app-context";
import { useRecordTitle } from "@/hooks/use-record-title";
import { sessionOccDate, startDateRow } from "@/lib/event-display-utils";
import { preloadRouteQuery } from "@/lib/route-preload";
import { isTeamLead } from "@/lib/team-utils";
import { isAwaitingResult } from "@/lib/zero-result";

interface EventAccess {
  canApproveUpdates: boolean;
  canCancelPast: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canManage: boolean;
  canManageAttendance: boolean;
  canManageFeedback: boolean;
  canManageInterest: boolean;
  canManagePhotos: boolean;
  canManageVolunteers: boolean;
  canUploadUpdateImages: boolean;
  isMember: boolean;
  isTeamMember: boolean;
}

const protectedKalakritiEventAccess: EventAccess = {
  canApproveUpdates: false,
  canCancelPast: false,
  canCreate: false,
  canEdit: false,
  canManage: false,
  canManageAttendance: false,
  canManageFeedback: false,
  canManageInterest: false,
  canManagePhotos: false,
  canManageVolunteers: false,
  canUploadUpdateImages: false,
  isMember: false,
  isTeamMember: false,
};

function protectKalakritiEventAccess(
  access: EventAccess,
  isManagedByKalakriti: boolean
): EventAccess {
  if (!isManagedByKalakriti) {
    return access;
  }
  return {
    ...protectedKalakritiEventAccess,
    canEdit: access.canEdit,
    canManageInterest: access.canManageInterest,
    isMember: access.isMember,
    isTeamMember: access.isTeamMember,
  };
}

function selectManagerInterests<T>(
  canManageInterest: boolean,
  interests: readonly T[]
): readonly T[] {
  return canManageInterest ? interests : [];
}

function KalakritiManagedEventBanner({
  edition,
}: {
  edition?: { year: number };
}) {
  return (
    <div className="border-primary/30 bg-primary/5 mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
      <div>
        <p className="font-medium">Managed by Kalakriti</p>
        <p className="text-muted-foreground text-sm">
          {edition
            ? "Event details can be edited here. Volunteer add and remove stay on the Edition workspace."
            : "This event is read-only outside its Kalakriti Edition."}
        </p>
      </div>
      {edition ? (
        <Button
          nativeButton={false}
          render={
            <Link
              params={{ year: String(edition.year) }}
              to="/kalakriti/$year"
            />
          }
          variant="outline"
        >
          Open Edition
        </Button>
      ) : null}
    </div>
  );
}

function deriveDisplayEvent(
  event: EventRow,
  occDate: string | undefined
): { displayEvent: EventRow; isVirtualOccurrence: boolean } {
  const isVirtualOccurrence =
    !!occDate && !!event.recurrenceRule && !event.seriesId;
  if (!isVirtualOccurrence) {
    return { displayEvent: event, isVirtualOccurrence: false };
  }
  return {
    displayEvent: {
      ...event,
      ...applyOccurrenceDate(event.startTime, event.endTime, occDate),
      ...(event.inheritVolunteers
        ? {}
        : { members: [] as typeof event.members }),
    },
    isVirtualOccurrence: true,
  };
}

function deriveSeriesParent(
  event: EventRow,
  parentEvent: EventRow | null,
  displayEvent: EventRow
): EventRow | undefined {
  if (event.seriesId) {
    return parentEvent ?? undefined;
  }
  if (displayEvent !== event) {
    return event;
  }
}

function hasUpdateImageUploadAccess(
  hasPermission: ReturnType<typeof useApp>["hasPermission"],
  isLead: boolean
): boolean {
  return isLead || hasPermission("event_updates.create");
}

function resolveEventDetailPermissions(input: {
  hasPermission: ReturnType<typeof useApp>["hasPermission"];
  isEditionAdmin: boolean;
  isLead: boolean;
}) {
  const { hasPermission, isEditionAdmin, isLead } = input;
  const canManage = hasPermission("events.edit") || isLead;
  return {
    canApproveUpdates: hasPermission("event_updates.approve") || isLead,
    canCreate: hasPermission("events.create") || isLead,
    canEdit: canManage || isEditionAdmin,
    canManage,
    canManageAttendance: hasPermission("events.manage_attendance") || isLead,
    canManageFeedback: hasPermission("events.manage_feedback") || isLead,
    canManageInterest: hasPermission("events.manage_interest") || isLead,
    canManagePhotos: hasPermission("events.manage_photos") || isLead,
    canUploadUpdateImages: hasUpdateImageUploadAccess(hasPermission, isLead),
  };
}

// biome-ignore assist/source/useSortedKeys: TanStack Router option order preserves route type inference.
export const Route = createFileRoute("/_app/events/$id")({
  validateSearch: z.object({
    occDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    tab: z
      .enum(["volunteers", "updates", "photos", "feedback", "expenses"])
      .optional(),
  }),
  loader: ({ abortController, context, params }) => {
    preloadRouteQuery(
      context.zero,
      queries.teamEvent.byId({ id: params.id }),
      abortController.signal
    );
    preloadRouteQuery(
      context.zero,
      queries.kalakritiEdition.byTeamEventId({ teamEventId: params.id }),
      abortController.signal
    );
    preloadRouteQuery(
      context.zero,
      queries.eventUpdate.approvedByEvent({ eventId: params.id }),
      abortController.signal
    );
    // Pending update/photo preloads omitted — conditionally fetched based on
    // permissions inside EventDetail (approvers get all, others get own only).
    preloadRouteQuery(
      context.zero,
      queries.eventPhoto.approvedByEvent({ eventId: params.id }),
      abortController.signal
    );
    preloadRouteQuery(
      context.zero,
      queries.eventImmichAlbum.byEvent({ eventId: params.id }),
      abortController.signal
    );
  },
  head: () => ({
    meta: [{ title: `Event Details | ${env.VITE_APP_NAME}` }],
  }),
  component: EventDetailRouteComponent,
});

function EventDetailRouteComponent() {
  const { id } = Route.useParams();
  const { occDate: occDateParam } = Route.useSearch();
  const { photosAsked, session } = Route.useRouteContext();
  const { hasPermission } = useApp();

  const [eventResult, eventStatus] = useQuery(queries.teamEvent.byId({ id }));
  const event = (eventResult ?? null) as EventRow | null;
  useRecordTitle(event?.name);
  const [kalakritiEdition] = useQuery(
    queries.kalakritiEdition.byTeamEventId({ teamEventId: id })
  );
  const [myKalakritiAccess] = useQuery(
    queries.kalakritiAssignment.myAccess({
      editionId: kalakritiEdition?.id ?? "",
    }),
    { enabled: !!kalakritiEdition?.id }
  );

  const [teamResult] = useQuery(
    queries.team.byId({ id: event?.teamId ?? "" }),
    {
      enabled: !!event?.teamId,
    }
  );
  const team = (teamResult ?? null) as TeamDetailData | null;

  const [parentResult] = useQuery(
    queries.teamEvent.byId({ id: event?.seriesId ?? "" }),
    { enabled: !!event?.seriesId }
  );
  const parentEvent = (parentResult ?? null) as EventRow | null;

  const isLead = team ? isTeamLead(team.members, session.user.id) : false;
  const isEditionAdmin =
    hasPermission("kalakriti.admin") ||
    myKalakritiAccess?.assignments.some(
      (assignment) => assignment.responsibility === "edition_admin"
    ) === true;
  const {
    canApproveUpdates,
    canCreate,
    canEdit,
    canManage,
    canManageAttendance,
    canManageFeedback,
    canManageInterest,
    canManagePhotos,
    canUploadUpdateImages,
  } = resolveEventDetailPermissions({
    hasPermission,
    isEditionAdmin,
    isLead,
  });

  const [myInterests] = useQuery(
    queries.eventInterest.myByEvent({ eventId: id })
  );
  const [managerInterests] = useQuery(
    queries.eventInterest.managerByEvent({ eventId: id }),
    { enabled: canManageInterest }
  );

  if (!event && isAwaitingResult(eventStatus)) {
    return (
      <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
        <RecordDetailSkeleton />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
        <RecordNotFound
          backLabel="Back to events"
          backTo="/events"
          noun="Event"
        />
      </div>
    );
  }

  const interests = selectManagerInterests(canManageInterest, managerInterests);
  const myInterest = (myInterests[0] ?? null) as
    | (EventInterest & { user: User | undefined })
    | null;
  const isMember = event.members.some((m) => m.userId === session.user.id);
  const isTeamMember =
    team?.members.some((m) => m.userId === session.user.id) ?? false;

  // The series parent's own date is its first session, not a virtual one.
  const occDate = sessionOccDate(event, occDateParam);
  // A link to the start date opens the saved row there when one is live,
  // as sign-ups on that date land on it.
  const firstRow = startDateRow(event);
  if (occDateParam && !occDate && firstRow && !firstRow.cancelled) {
    return <Navigate params={{ id: firstRow.id }} replace to="/events/$id" />;
  }
  const { displayEvent } = deriveDisplayEvent(event, occDate);

  const seriesParent = deriveSeriesParent(event, parentEvent, displayEvent);
  const isManagedByKalakriti = event.managementDomain === "kalakriti";
  const access = protectKalakritiEventAccess(
    {
      canApproveUpdates,
      canCancelPast: hasPermission("events.cancel"),
      canCreate,
      canEdit,
      canManage,
      canManageAttendance,
      canManageFeedback,
      canManageInterest,
      canManagePhotos,
      canManageVolunteers: canManage,
      canUploadUpdateImages,
      isMember,
      isTeamMember,
    },
    isManagedByKalakriti
  );

  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      {isManagedByKalakriti ? (
        <KalakritiManagedEventBanner edition={kalakritiEdition} />
      ) : null}
      {/* Photos are asked where they come up: an event the person has joined. */}
      {access.isMember && !photosAsked ? (
        <div className="mb-4">
          <ConsentQuestion purpose="photos" />
        </div>
      ) : null}
      <EventDetail
        canApproveUpdates={access.canApproveUpdates}
        canCancelPast={access.canCancelPast}
        canCreate={access.canCreate}
        canEdit={access.canEdit}
        canManage={access.canManage}
        canManageAttendance={access.canManageAttendance}
        canManageFeedback={access.canManageFeedback}
        canManageInterest={access.canManageInterest}
        canManagePhotos={access.canManagePhotos}
        canManageVolunteers={access.canManageVolunteers}
        canUploadUpdateImages={access.canUploadUpdateImages}
        event={displayEvent}
        interests={
          interests as readonly (EventInterest & {
            user: User | undefined;
          })[]
        }
        isMember={access.isMember}
        isTeamMember={access.isTeamMember}
        kalakritiEditionId={kalakritiEdition?.id}
        myInterest={myInterest ?? null}
        occDate={occDate}
        parentEvent={seriesParent}
        team={team}
      />
    </div>
  );
}
