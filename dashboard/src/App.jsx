import React, { Suspense, lazy, useEffect, useState } from "react";
import { apiRequest } from "./api";
import ServerSelector from "./components/ServerSelector";
import MemberPortal from "./components/MemberPortal";
import DashboardShell from "./components/DashboardShell";
import LandingPage from "./pages/LandingPage";
import { ShimmerText } from "./components/motion/MotionPrimitives";
import { isActivityRoute } from "./utils/activityDetect";

const ActivityArcade = lazy(() => import("./pages/ActivityArcade"));

export default function App() {
  const [screen, setScreen] = useState(() =>
    isActivityRoute() ? "activity" : "loading"
  );
  const [session, setSession] = useState(null);
  const [selectedServer, setSelectedServer] = useState(null);
  const [installingId, setInstallingId] = useState(null);
  const [refreshingGuilds, setRefreshingGuilds] = useState(false);

  async function fetchSessionAndRoute(desiredView = null, desiredGuildId = null) {
    try {
      const data = await apiRequest("/api/session");
      if (!data.authenticated) {
        if (desiredView && desiredView !== "landing") {
          window.location.href = "/auth/discord";
          return;
        }
        setSession(null);
        setScreen("landing");
        return;
      }

      setSession(data);
      const guilds = data.guilds || [];

      if (desiredGuildId) {
        const match = guilds.find((g) => g.id === desiredGuildId);
        if (match) {
          setSelectedServer(match);
          if (desiredView === "member" && match.installed) {
            setScreen("member");
            return;
          }
          if (match.canManage && match.installed) {
            setScreen("dashboard");
            return;
          }
          if (match.installed) {
            setScreen("member");
            return;
          }
        }
      }

      if (
        desiredView === "servers" ||
        desiredView === "dashboard" ||
        desiredView === "member"
      ) {
        setScreen("servers");
        return;
      }

      setScreen("landing");
    } catch (error) {
      console.error("Session restore error:", error);
      setScreen("landing");
    }
  }

  useEffect(() => {
    if (isActivityRoute()) {
      setScreen("activity");
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const view = params.get("view");
    const guildId = params.get("guild");
    const authenticated = params.get("authenticated");

    if (view || guildId || authenticated) {
      window.history.replaceState({}, "", window.location.pathname);
      fetchSessionAndRoute(view || "servers", guildId);
    } else {
      setScreen("landing");
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (isActivityRoute()) {
        setScreen("activity");
      } else {
        setScreen("landing");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  async function refreshGuilds() {
    try {
      setRefreshingGuilds(true);
      const res = await apiRequest("/api/guilds/refresh", { method: "POST" });
      if (res?.guilds) {
        setSession((prev) => (prev ? { ...prev, guilds: res.guilds } : prev));
      }
    } catch (err) {
      console.error("Guild refresh failed:", err);
    } finally {
      setRefreshingGuilds(false);
    }
  }

  async function installBot(server) {
    try {
      setInstallingId(server.id);
      const data = await apiRequest(`/api/guilds/${server.id}/invite`);
      if (data?.url) {
        window.location.href = data.url;
        return;
      }
      setInstallingId(null);
    } catch (error) {
      console.error("Install error:", error);
      setInstallingId(null);
    }
  }

  function selectAdmin(server) {
    setSelectedServer(server);
    setScreen("dashboard");
  }

  function selectMember(server) {
    setSelectedServer(server);
    setScreen("member");
  }

  function logout() {
    window.location.href = "/auth/logout";
  }

  if (screen === "activity") {
    return (
      <Suspense
        fallback={
          <div className="loading-screen" aria-busy="true">
            <div className="loading-logo">
              <ShimmerText>FALLENANGEL ARCADE</ShimmerText>
            </div>
            <div className="loading-line" />
          </div>
        }
      >
        <ActivityArcade
          onExitToHome={() => {
            window.history.pushState({}, "", "/");
            setScreen("landing");
          }}
        />
      </Suspense>
    );
  }

  if (screen === "loading") {
    return (
      <div className="loading-screen" aria-busy="true">
        <div className="loading-logo">
          <ShimmerText>FALLENANGEL</ShimmerText>
        </div>
        <div className="loading-line" />
      </div>
    );
  }

  if (screen === "landing") {
    return (
      <LandingPage
        onAddToDiscord={() => {
          window.location.href = "/auth/install?return_to=home";
        }}
        onDashboard={async () => {
          setScreen("loading");
          await fetchSessionAndRoute("servers");
        }}
      />
    );
  }

  if (screen === "servers") {
    return (
      <ServerSelector
        user={session?.user}
        guilds={session?.guilds || []}
        installingId={installingId}
        refreshing={refreshingGuilds}
        onRefresh={refreshGuilds}
        onBack={() => setScreen("landing")}
        onSelectAdmin={selectAdmin}
        onSelectMember={selectMember}
        onInstall={installBot}
        onLogout={logout}
      />
    );
  }

  if (screen === "member" && selectedServer) {
    return (
      <MemberPortal
        server={selectedServer}
        user={session?.user}
        onBackToServers={() => setScreen("servers")}
        onSwitchToAdmin={() => setScreen("dashboard")}
        onLogout={logout}
      />
    );
  }

  if (screen === "dashboard" && selectedServer) {
    return (
      <DashboardShell
        server={selectedServer}
        user={session?.user}
        onSwitchServer={() => setScreen("servers")}
        onSwitchToMember={() => setScreen("member")}
        onLogout={logout}
      />
    );
  }

  return null;
}
