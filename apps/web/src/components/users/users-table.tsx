import {
  Delete02Icon,
  Edit02Icon,
  Key01Icon,
  NotificationIcon,
  ShieldKeyIcon,
  UserBlock01Icon,
  UserCheck01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import type { ColumnVisibilityState } from "@tanstack/react-table";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useState } from "react";

import { DataTableWrapper } from "@/components/data-table/data-table-wrapper";
import { optionsFromRows } from "@/components/data-table/filter-fields";
import { FormModal } from "@/components/form/form-modal";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { contactActions } from "@/components/shared/contact-actions";
import { PageHeaderMenu } from "@/components/shared/page-header";
import { ResponsiveActionMenu } from "@/components/shared/responsive-action-menu";
import { RowActionsButton } from "@/components/shared/row-actions-button";
import { BanUserForm } from "@/components/users/ban-user-form";
import { PasswordForm } from "@/components/users/password-form";
import { UserDetailSheet } from "@/components/users/user-detail-sheet";
import {
  createUserFilterFields,
  getUserFilterValue,
  useMigrateLegacyUserFilterParams,
} from "@/components/users/user-filters";
import {
  type EditUserFormValues,
  toEditUserFormValues,
  UserForm,
} from "@/components/users/user-form";
import { UserNotificationsForm } from "@/components/users/user-notifications-form";
import { searchUser } from "@/components/users/user-search";
import { createUserColumns } from "@/components/users/user-table-columns";
import { useApp } from "@/context/app-context";
import type { AdminUser } from "@/functions/user-admin-reads";
import { authClient } from "@/lib/auth-client";

type RowFormKind =
  | "ban"
  | "delete"
  | "edit"
  | "notifications"
  | "password"
  | "two-factor";
type RowFormAction = {
  kind: RowFormKind;
  userId: string;
} | null;

interface UsersTableProps {
  /** The user whose detail sheet is open; its header reuses the row actions. */
  detailUser?: AdminUser | null;
  isLoading?: boolean;
  onBanUser: (
    userId: string,
    banReason: string,
    banExpires?: string
  ) => Promise<void>;
  onDelete: (userId: string) => Promise<void>;
  onDetailOpenChange?: (open: boolean) => void;
  onResetTwoFactor: (userId: string) => Promise<void>;
  onRowClick?: (user: AdminUser) => void;
  onSetPassword: (userId: string, newPassword: string) => Promise<void>;
  onUnbanUser: (userId: string) => Promise<void>;
  onUpdateUser: (value: EditUserFormValues) => Promise<void>;
  roleOptions?: { label: string; value: string }[];
  toolbarActions?: ReactNode;
  users: AdminUser[];
}

interface UserActionsMenuProps {
  isBanning: boolean;
  isDeleting: boolean;
  onOpenForm: (kind: RowFormKind) => void;
  onUnbanUser: () => Promise<void>;
  user: AdminUser;
}

interface UserRowActionDialogsProps {
  activeRowForm: RowFormAction;
  isDeleting: boolean;
  onBanUser: (
    userId: string,
    banReason: string,
    banExpires?: string
  ) => Promise<void>;
  onCloseForm: (kind: RowFormKind) => void;
  onDelete: () => Promise<void>;
  onResetTwoFactor: () => Promise<void>;
  onSetPassword: (userId: string, newPassword: string) => Promise<void>;
  onUpdateUser: (value: EditUserFormValues) => Promise<void>;
  roleOptions?: { label: string; value: string }[];
  user: AdminUser;
}

/** A super_admin's action for a lost phone, offered while 2FA is on. */
function useResetTwoFactorAction(
  user: AdminUser,
  onOpenForm: (kind: RowFormKind) => void
) {
  const { hasPermission } = useApp();
  if (!(user.twoFactorEnabled && hasPermission("users.reset_two_factor"))) {
    return [];
  }
  return [
    {
      icon: ShieldKeyIcon,
      id: "reset-two-factor",
      label: "Reset two-factor",
      onSelect: () => onOpenForm("two-factor"),
    },
  ];
}

interface UserRowActionsProps {
  isBanning: boolean;
  isDeleting: boolean;
  onOpenForm: (userId: string, kind: RowFormKind) => void;
  onSetBanningUserId: Dispatch<SetStateAction<string | null>>;
  onUnbanUser: (userId: string) => Promise<void>;
  user: AdminUser;
}

interface UserActionsCellProps {
  isBanning: boolean;
  isDeleting: boolean;
  onOpenForm: (userId: string, kind: RowFormKind) => void;
  onSetBanningUserId: Dispatch<SetStateAction<string | null>>;
  onUnbanUser: (userId: string) => Promise<void>;
  user: AdminUser;
}

const DEFAULT_COLUMN_VISIBILITY: ColumnVisibilityState = {
  banExpires: false,
  banReason: false,
  emailVerified: false,
  isOnWhatsapp: false,
  phone: false,
  updatedAt: false,
};

function UserActionsMenu({
  isBanning,
  isDeleting,
  onOpenForm,
  onUnbanUser,
  user,
}: UserActionsMenuProps) {
  const { data: session } = authClient.useSession();
  const isSelf = user.id === (session?.user?.id ?? "");
  const isBanned = Boolean(user.banned);
  const stableOnClick0 = useEventCallback(
    (e: { stopPropagation: () => void }) => e.stopPropagation()
  );
  const stableOnClick1 = useEventCallback(() => {
    onOpenForm("edit");
  });
  const stableOnClick2 = useEventCallback(() => {
    onOpenForm("password");
  });
  const stableOnClick3 = useEventCallback(() => {
    onOpenForm("notifications");
  });
  const stableOnClick4 = useEventCallback(async () => {
    await onUnbanUser();
  });
  const stableOnClick5 = useEventCallback(() => {
    onOpenForm("ban");
  });
  const stableOnClick6 = useEventCallback(() => {
    onOpenForm("delete");
  });
  const resetTwoFactorActions = useResetTwoFactorAction(user, onOpenForm);

  return (
    <ResponsiveActionMenu
      title={`${user.name} actions`}
      trigger={<RowActionsButton onClick={stableOnClick0} />}
      actions={[
        ...(isSelf ? [] : contactActions(user)),
        {
          id: "edit",
          icon: Edit02Icon,
          label: "Edit",
          onSelect: stableOnClick1,
        },
        {
          id: "reset-password",
          icon: Key01Icon,
          label: "Reset password",
          onSelect: stableOnClick2,
        },
        ...resetTwoFactorActions,
        {
          id: "notifications",
          icon: NotificationIcon,
          label: "Notifications",
          onSelect: stableOnClick3,
        },
        isBanned
          ? {
              id: "unban",
              icon: UserCheck01Icon,
              label: isBanning ? "Unbanning..." : "Unban user",
              disabled: isSelf || isBanning,
              onSelect: stableOnClick4,
            }
          : {
              id: "ban",
              icon: UserBlock01Icon,
              label: "Ban user",
              disabled: isSelf || isBanning,
              onSelect: stableOnClick5,
            },
        {
          id: "delete",
          icon: Delete02Icon,
          label: "Delete",
          disabled: isSelf || isDeleting,
          onSelect: stableOnClick6,
          destructive: true,
          group: "destructive",
        },
      ]}
    />
  );
}

function UserRowActions({
  isBanning,
  isDeleting,
  onOpenForm,
  onSetBanningUserId,
  onUnbanUser,
  user,
}: UserRowActionsProps) {
  const handleUnban = useEventCallback(async () => {
    onSetBanningUserId(user.id);
    await onUnbanUser(user.id).finally(() => onSetBanningUserId(null));
  });

  const handleOpenForm = useEventCallback((kind: RowFormKind) => {
    onOpenForm(user.id, kind);
  });

  return (
    <UserActionsMenu
      isBanning={isBanning}
      isDeleting={isDeleting}
      onOpenForm={handleOpenForm}
      onUnbanUser={handleUnban}
      user={user}
    />
  );
}

function UserSheetActions({
  isBanning,
  isDeleting,
  onOpenForm,
  onSetBanningUserId,
  onUnbanUser,
  user,
}: UserRowActionsProps) {
  const { data: session } = authClient.useSession();
  const isSelf = user.id === (session?.user?.id ?? "");
  const isBanned = Boolean(user.banned);
  const handleUnban = useEventCallback(async () => {
    onSetBanningUserId(user.id);
    await onUnbanUser(user.id).finally(() => onSetBanningUserId(null));
  });
  const resetTwoFactorActions = useResetTwoFactorAction(user, (kind) =>
    onOpenForm(user.id, kind)
  );

  return (
    <>
      <Button
        onClick={() => onOpenForm(user.id, "edit")}
        type="button"
        variant="outline"
      >
        <HugeiconsIcon className="size-4" icon={Edit02Icon} strokeWidth={2} />
        Edit
      </Button>
      <Button
        onClick={() => onOpenForm(user.id, "password")}
        type="button"
        variant="outline"
      >
        <HugeiconsIcon className="size-4" icon={Key01Icon} strokeWidth={2} />
        Reset password
      </Button>
      <PageHeaderMenu
        actions={[
          ...(isSelf ? [] : contactActions(user)),
          ...resetTwoFactorActions,
          {
            icon: NotificationIcon,
            id: "notifications",
            label: "Notifications",
            onSelect: () => onOpenForm(user.id, "notifications"),
          },
          isBanned
            ? {
                disabled: isSelf || isBanning,
                icon: UserCheck01Icon,
                id: "unban",
                label: isBanning ? "Unbanning..." : "Unban user",
                onSelect: handleUnban,
              }
            : {
                disabled: isSelf || isBanning,
                icon: UserBlock01Icon,
                id: "ban",
                label: "Ban user",
                onSelect: () => onOpenForm(user.id, "ban"),
              },
          {
            destructive: true,
            disabled: isSelf || isDeleting,
            icon: Delete02Icon,
            id: "delete",
            label: "Delete user",
            onSelect: () => onOpenForm(user.id, "delete"),
          },
        ]}
        title={`${user.name} actions`}
      />
    </>
  );
}

function UserActionsCell({
  isBanning,
  isDeleting,
  onOpenForm,
  onSetBanningUserId,
  onUnbanUser,
  user,
}: UserActionsCellProps) {
  return (
    <UserRowActions
      isBanning={isBanning}
      isDeleting={isDeleting}
      onOpenForm={onOpenForm}
      onSetBanningUserId={onSetBanningUserId}
      onUnbanUser={onUnbanUser}
      user={user}
    />
  );
}

function UserRowActionDialogs({
  activeRowForm,
  isDeleting,
  onBanUser,
  onCloseForm,
  onDelete,
  onResetTwoFactor,
  onSetPassword,
  onUpdateUser,
  roleOptions,
  user,
}: UserRowActionDialogsProps) {
  const { data: session } = authClient.useSession();
  const isSelf = user.id === (session?.user?.id ?? "");
  const isDeleteOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "delete";
  const isEditOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "edit";
  const isPasswordOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "password";
  const isBanOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "ban";
  const isNotificationsOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "notifications";
  const isTwoFactorOpen =
    activeRowForm?.userId === user.id && activeRowForm.kind === "two-factor";
  const [isResettingTwoFactor, setIsResettingTwoFactor] = useState(false);
  const handleResetTwoFactor = useEventCallback(async () => {
    setIsResettingTwoFactor(true);
    await onResetTwoFactor().finally(() => setIsResettingTwoFactor(false));
  });
  const stableOnOpenChange7 = useEventCallback((open: boolean) => {
    if (!open) {
      onCloseForm("edit");
    }
  });
  const stableOnCancel8 = useEventCallback(() => onCloseForm("edit"));
  const stableOnSubmit9 = useEventCallback(
    async (value: EditUserFormValues) => {
      await onUpdateUser(value);
      onCloseForm("edit");
    }
  );
  const stableOnOpenChange10 = useEventCallback((open: boolean) => {
    if (!open) {
      onCloseForm("password");
    }
  });
  const stableOnCancel11 = useEventCallback(() => onCloseForm("password"));
  const stableOnSubmit12 = useEventCallback(
    async (value: { newPassword: string; userId: string }) => {
      await onSetPassword(value.userId, value.newPassword);
      onCloseForm("password");
    }
  );
  const stableOnOpenChange13 = useEventCallback((open: boolean) => {
    if (!open) {
      onCloseForm("ban");
    }
  });
  const stableOnCancel14 = useEventCallback(() => onCloseForm("ban"));
  const stableOnSubmit15 = useEventCallback(
    async (value: {
      banExpires?: string;
      banReason?: string;
      userId: string;
    }) => {
      await onBanUser(value.userId, value.banReason ?? "", value.banExpires);
      onCloseForm("ban");
    }
  );
  const stableOnOpenChange16 = useEventCallback((open: boolean) => {
    if (!open) {
      onCloseForm("notifications");
    }
  });
  const stableOnOpenChange17 = useEventCallback((open: boolean) => {
    if (!open) {
      onCloseForm("delete");
    }
  });

  return (
    <>
      <FormModal
        description="Update user profile details, status flags, and role."
        onOpenChange={stableOnOpenChange7}
        open={isEditOpen}
        title={`Edit ${user.name}`}
      >
        {isEditOpen ? (
          <UserForm
            initialValues={toEditUserFormValues(user)}
            key={`edit-${user.id}`}
            mode="edit"
            onCancel={stableOnCancel8}
            onSubmit={stableOnSubmit9}
            roleOptions={roleOptions}
          />
        ) : null}
      </FormModal>

      <FormModal
        description="Set a new password without changing profile details."
        onOpenChange={stableOnOpenChange10}
        open={isPasswordOpen}
        size="md"
        title={`Reset password for ${user.name}`}
      >
        {isPasswordOpen ? (
          <PasswordForm
            key={`password-${user.id}`}
            onCancel={stableOnCancel11}
            onSubmit={stableOnSubmit12}
            user={user}
          />
        ) : null}
      </FormModal>

      <FormModal
        description="Ban this user as a separate admin action."
        onOpenChange={stableOnOpenChange13}
        open={isBanOpen}
        size="md"
        title={`Ban ${user.name}`}
      >
        {isBanOpen ? (
          <BanUserForm
            key={`ban-${user.id}`}
            onCancel={stableOnCancel14}
            onSubmit={stableOnSubmit15}
            user={user}
          />
        ) : null}
      </FormModal>

      <FormModal
        description="View and update notification preferences for this user."
        onOpenChange={stableOnOpenChange16}
        open={isNotificationsOpen}
        size="md"
        title={`Notifications for ${user.name}`}
      >
        {isNotificationsOpen ? (
          <UserNotificationsForm
            key={`notifications-${user.id}`}
            userId={user.id}
          />
        ) : null}
      </FormModal>

      <ConfirmDialog
        confirmLabel="Delete user"
        description={`Are you sure you want to delete ${user.name}? This action cannot be undone.`}
        loading={isDeleting}
        loadingLabel="Deleting..."
        onConfirm={onDelete}
        onOpenChange={stableOnOpenChange17}
        open={isDeleteOpen && !isSelf}
        title="Delete user"
      />

      <ConfirmDialog
        confirmLabel="Reset two-factor"
        description={`${user.name} will be logged out everywhere, and their authenticator app and backup codes will stop working. They can set up two-factor again at their next log in; admin accounts must.`}
        loading={isResettingTwoFactor}
        loadingLabel="Resetting..."
        onConfirm={handleResetTwoFactor}
        onOpenChange={(open) => {
          if (!open) {
            onCloseForm("two-factor");
          }
        }}
        open={isTwoFactorOpen}
        title={`Reset two-factor for ${user.name}`}
      />
    </>
  );
}

export function UsersTable({
  detailUser = null,
  isLoading,
  onBanUser,
  onDelete,
  onDetailOpenChange,
  onResetTwoFactor,
  onRowClick,
  onSetPassword,
  onUnbanUser,
  onUpdateUser,
  roleOptions,
  toolbarActions,
  users,
}: UsersTableProps) {
  useMigrateLegacyUserFilterParams();
  const filterFields = createUserFilterFields(
    roleOptions ?? [],
    optionsFromRows(
      users,
      (row) => row.registrationGroup,
      (row) => row.registrationGroup ?? ""
    )
  );
  const [activeRowForm, setActiveRowForm] = useState<RowFormAction>(null);
  const [banningUserId, setBanningUserId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const activeUser =
    activeRowForm === null
      ? null
      : (users.find((user) => user.id === activeRowForm.userId) ?? null);

  const closeForm = useEventCallback((kind: RowFormKind) => {
    setActiveRowForm((current) => (current?.kind === kind ? null : current));
  });

  const openForm = useEventCallback((userId: string, kind: RowFormKind) => {
    setActiveRowForm({ kind, userId });
  });

  const handleDialogDelete = useEventCallback(async () => {
    if (activeRowForm === null) {
      return;
    }
    setIsDeleting(true);
    await onDelete(activeRowForm.userId).finally(() => setIsDeleting(false));
    setActiveRowForm(null);
  });

  const handleDialogBan = useEventCallback(
    async (userId: string, banReason: string, banExpires?: string) => {
      setBanningUserId(userId);
      await onBanUser(userId, banReason, banExpires).finally(() =>
        setBanningUserId(null)
      );
      setActiveRowForm(null);
    }
  );

  const handleDialogUpdateUser = useEventCallback(
    async (value: EditUserFormValues) => {
      await onUpdateUser(value);
      setActiveRowForm(null);
    }
  );

  const handleDialogSetPassword = useEventCallback(
    async (userId: string, newPassword: string) => {
      await onSetPassword(userId, newPassword);
      setActiveRowForm(null);
    }
  );

  const handleDialogResetTwoFactor = useEventCallback(async () => {
    if (activeRowForm === null) {
      return;
    }
    await onResetTwoFactor(activeRowForm.userId);
    setActiveRowForm(null);
  });

  const handleFilteredDataChange = useEventCallback((filtered: AdminUser[]) => {
    if (activeRowForm && !filtered.some((u) => u.id === activeRowForm.userId)) {
      setActiveRowForm(null);
    }
  });

  const renderActions = useEventCallback((user: AdminUser) => (
    <UserActionsCell
      isBanning={banningUserId === user.id}
      isDeleting={isDeleting}
      onOpenForm={openForm}
      onSetBanningUserId={setBanningUserId}
      onUnbanUser={onUnbanUser}
      user={user}
    />
  ));

  const roleNames = new Map(
    (roleOptions ?? []).map((option) => [option.value, option.label])
  );
  const columns = createUserColumns(renderActions, roleNames);
  const stableGetRowId18 = useEventCallback((user: { id: string }) => user.id);

  return (
    <>
      <DataTableWrapper<AdminUser>
        columns={columns}
        data={users}
        defaultColumnVisibility={DEFAULT_COLUMN_VISIBILITY}
        emptyMessage="No users found."
        compactOnMobile
        filter={{
          fields: filterFields,
          getValue: getUserFilterValue,
        }}
        getRowId={stableGetRowId18}
        isLoading={isLoading}
        onFilteredDataChange={handleFilteredDataChange}
        onRowClick={onRowClick}
        paginationSizes={[10, 20, 50]}
        searchFn={searchUser}
        searchPlaceholder="Search users..."
        storageKey="users_table_state_v1"
        tableLayout={{
          columnsDraggable: true,
          columnsMovable: true,
          columnsPinnable: true,
          columnsResizable: true,
          columnsVisibility: true,
        }}
        toolbarActions={toolbarActions}
      />
      <UserDetailSheet
        actions={
          detailUser ? (
            <UserSheetActions
              isBanning={banningUserId === detailUser.id}
              isDeleting={isDeleting}
              onOpenForm={openForm}
              onSetBanningUserId={setBanningUserId}
              onUnbanUser={onUnbanUser}
              user={detailUser}
            />
          ) : null
        }
        onOpenChange={(open) => onDetailOpenChange?.(open)}
        open={Boolean(detailUser)}
        roleName={
          roleOptions?.find((option) => option.value === detailUser?.role)
            ?.label
        }
        user={detailUser}
      />
      {activeUser ? (
        <UserRowActionDialogs
          activeRowForm={activeRowForm}
          isDeleting={isDeleting}
          onBanUser={handleDialogBan}
          onCloseForm={closeForm}
          onDelete={handleDialogDelete}
          onResetTwoFactor={handleDialogResetTwoFactor}
          onSetPassword={handleDialogSetPassword}
          onUpdateUser={handleDialogUpdateUser}
          roleOptions={roleOptions}
          user={activeUser}
        />
      ) : null}
    </>
  );
}
