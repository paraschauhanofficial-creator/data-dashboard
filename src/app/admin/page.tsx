"use client";

import { useEffect, useState } from "react";
import { PageShell, PageLoading, Panel } from "@/components/ui/Page";
import { inputClass } from "@/components/ui/Controls";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import Button from "@/components/ui/Button";
import { supabase } from "@/lib/supabase";
import { authFetch } from "@/lib/auth-fetch";
import { Check, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import AccessRequests from "./AccessRequests";
import ChangePassword from "./ChangePassword";

type Profile = {
  id: string;
  full_name: string | null;
  email: string;
  role: string;
  is_active: boolean;
};

export default function AdminPage() {
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState("");
const [newEmail, setNewEmail] = useState("");
const [newPassword, setNewPassword] = useState("");
const [newRole, setNewRole] = useState("staff");
const [creatingUser, setCreatingUser] = useState(false);

const [authLoading, setAuthLoading] = useState(true);
const router = useRouter();

  useEffect(() => {
  checkAuth();
}, []);





async function checkAuth() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    router.push("/login");
    return;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    router.push("/");
    return;
  }

  await loadUsers();
  await getCurrentUser();

  setAuthLoading(false);
}



async function getCurrentUser() {
  const { data } = await supabase.auth.getUser();

  if (!data.user) return;

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .single();

  setCurrentUser(profile);
}




  async function loadUsers() {
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });

    setUsers(data || []);
    setLoading(false);
  }






  // Admin actions run on the server (admin + two-factor checked there).
  async function adminAction(userId: string, payload: Record<string, unknown>, done: string) {
    setUpdating(userId);
    const res = await authFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...payload }),
    });
    setUpdating(null);
    const result = res ? await res.json().catch(() => ({})) : { error: "Not signed in" };
    if (!res || !res.ok) {
      setSuccess(`error: ${result.error ?? "Could not update"}`);
      return;
    }
    setSuccess(done);
    await loadUsers();
    setTimeout(() => setSuccess(null), 3000);
  }

  async function updateUserRole(userId: string, newRole: string) {
    await adminAction(userId, { action: "role", role: newRole }, "Role updated");
  }

  async function toggleUserStatus(userId: string, currentStatus: boolean) {
    if (currentUser?.role !== "admin") {
      setSuccess("error: Only admins can change status");
      return;
    }
    await adminAction(userId, { action: "active", active: !currentStatus }, "Status updated");
  }

  async function resetTwoFactor(user: Profile) {
    const who = user.full_name || user.email;
    if (!window.confirm(`Reset two-factor for ${who}? They will set up their authenticator app again at next sign-in.`)) return;
    await adminAction(user.id, { action: "reset-2fa" }, `Two-factor reset for ${who}`);
  }

  async function deleteUser(user: Profile) {
    const who = user.full_name || user.email;
    const typed = window.prompt(
      `Delete ${who} (${user.email}) permanently?\n\nTheir account and sign-in are removed and cannot be restored. To keep their history but stop access, switch them to Inactive instead.\n\nType DELETE to confirm.`
    );
    if (typed !== "DELETE") return;
    await adminAction(user.id, { action: "delete" }, `${who} deleted`);
  }

async function createUser() {
  try {
    setCreatingUser(true);

    const response = await authFetch("/api/admin/create-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: newEmail,
        password: newPassword,
        fullName: newName,
        role: newRole,
      }),
    });
    if (!response) {
      setSuccess("error: Not signed in");
      setCreatingUser(false);
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      setSuccess(`error: ${result.error}`);
      setCreatingUser(false);
      return;
    }

    await loadUsers();

    setShowCreateModal(false);

    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewRole("staff");

    setSuccess("User created successfully");

    setTimeout(() => {
      setSuccess(null);
    }, 3000);
  } catch {
    setSuccess("error: Failed to create user");
  } finally {
    setCreatingUser(false);
  }
}



  if (authLoading) return <PageLoading />;

  const isAdmin = currentUser?.role === "admin";

  return (
    <PageShell
      title="Admin panel"
      subtitle="Manage users and their permissions."
      action={
        isAdmin ? (
          <Button variant="primary" onClick={() => setShowCreateModal(true)}>
            <Plus size={16} />
            Add user
          </Button>
        ) : undefined
      }
    >
      {success && (
        <div
          role="status"
          className={`mb-4 rounded-lg border px-4 py-3 text-sm ${
            success.startsWith("error")
              ? "border-[var(--red)]/30 bg-[var(--red)]/10 text-[var(--red)]"
              : "border-[var(--green)]/30 bg-[var(--green)]/10 text-[var(--green)]"
          }`}
        >
          {success}
        </div>
      )}

      {isAdmin && <AccessRequests onCreated={() => void loadUsers()} />}

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <h2 className="text-sm font-semibold">Users</h2>
          <span className="text-sm text-[var(--faint)]">{users.length}</span>
        </div>

        {loading ? (
          <div className="px-4 py-6 text-sm text-[var(--muted)]">Loading…</div>
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1fr)_140px_130px_110px_100px_90px] gap-4 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-[11.5px] text-[var(--faint)] md:grid">
              <div>User</div>
              <div>Role</div>
              <div>Status</div>
              <div className="text-right">Password</div>
              <div className="text-right">Two-factor</div>
              <div className="text-right">Remove</div>
            </div>
            {users.map((user) => {
              const busy = updating === user.id;
              return (
                <div
                  key={user.id}
                  className="grid grid-cols-2 items-center gap-3 border-b border-[var(--border)] px-4 py-3 md:grid-cols-[minmax(0,1fr)_140px_130px_110px_100px_90px] md:gap-4"
                >
                  <div className="col-span-2 min-w-0 md:col-span-1">
                    {user.full_name && <Name text={user.full_name} className="font-medium" />}
                    <span className="block break-all text-sm text-[var(--muted)]">{user.email}</span>
                  </div>
                  <select
                    value={user.role}
                    onChange={(e) => updateUserRole(user.id, e.target.value)}
                    disabled={!isAdmin || busy}
                    aria-label={`Role for ${user.email}`}
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    onClick={() => toggleUserStatus(user.id, user.is_active)}
                    disabled={!isAdmin || busy}
                    className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                      user.is_active
                        ? "border-[var(--green)]/30 bg-[var(--green)]/10 text-[var(--green)]"
                        : "border-[var(--red)]/30 bg-[var(--red)]/10 text-[var(--red)]"
                    }`}
                  >
                    {user.is_active ? <Check size={14} /> : <X size={14} />}
                    {user.is_active ? "Active" : "Inactive"}
                  </button>
                  <div className="text-right">
                    <ChangePassword user={user} disabled={!isAdmin || busy} />
                  </div>
                  <div className="text-right">
                    <button
                      onClick={() => resetTwoFactor(user)}
                      disabled={!isAdmin || busy}
                      className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--muted)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="text-right">
                    <button
                      onClick={() => deleteUser(user)}
                      disabled={!isAdmin || busy || user.id === currentUser?.id}
                      title={user.id === currentUser?.id ? "You can't delete your own account" : `Delete ${user.email}`}
                      className="h-9 rounded-lg border border-[var(--red)]/30 px-3 text-sm text-[var(--red)] hover:bg-[var(--red)]/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </Panel>

      <Modal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Create user"
        subtitle="They sign in with this email and the temporary password."
        footer={
          <>
            <Button onClick={() => setShowCreateModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={createUser} disabled={creatingUser}>
              {creatingUser ? "Creating…" : "Create user"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" className={inputClass} />
          <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Email address" type="email" className={inputClass} />
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Temporary password" className={inputClass} />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className={inputClass} aria-label="Role">
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
          </select>
        </div>
      </Modal>
    </PageShell>
  );
}
