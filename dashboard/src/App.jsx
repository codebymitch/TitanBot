import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { apiRequest } from "./api";
import ServerSelector from "./components/ServerSelector";
import MemberPortal from "./components/MemberPortal";
import DashboardShell from "./components/DashboardShell";
import LandingPage from "./pages/LandingPage";
import LegalPage from "./pages/LegalPage";
import DocsPage from "./pages/DocsPage";
import PricingPage from "./pages/PricingPage";
import AboutPage from "./pages/AboutPage";
import StatusPage from "./pages/StatusPage";
import { ShimmerText, useToast } from "./components/motion/MotionPrimitives";
import { useSmoothScroll } from "./components/SmoothScroll";
import SplashLoader from "./components/SplashLoader";
import WeatherCanvas from "./components/WeatherCanvas";
import { NotFoundPage } from "./components/ErrorPages";
import { isActivityRoute } from "./utils/activityDetect";
import { applyWebSettings, loadWebSettings, resolveEffectiveWeather } from "./utils/webSettings";

const ActivityArcade = lazy(() => import("./pages/ActivityArcade"));

function ScrollToTop({ routeKey }) {
  const { getLenis } = useSmoothScroll();

  useEffect(() => {
    const resetAllScrolls = () => {
      const lenis = getLenis?.();
      if (lenis && typeof lenis.scrollTo === "function") {
        try {
          lenis.scrollTo(0, { immediate: true });
        } catch {}
      }
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
      if (typeof document !== "undefined") {
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        document
          .querySelectorAll(".sapphire-main, .sapphire-sidebar, .sapphire-scroll")
          .forEach((el) => {
            el.scrollTop = 0;
          });
      }
    };

    resetAllScrolls();
    const rafId = requestAnimationFrame(resetAllScrolls);
    return () => cancelAnimationFrame(rafId);
  }, [routeKey, getLenis]);

  return null;
}

function parseRouteFromLocation() {
  if (typeof window === "undefined") return { view: "landing", guildId: null };
  if (isActivityRoute()) return { view: "activity", guildId: null };

  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(window.location.search);

  const dashPremiumMatch = pathname.match(/^\/dashboard\/(\d{17,20})\/premium$/);
  if (dashPremiumMatch) {
    return { view: "dashboard", guildId: dashPremiumMatch[1], tab: "premium" };
  }
  const dashMatch = pathname.match(/^\/dashboard\/(\d{17,20})$/);
  if (dashMatch) {
    return { view: "dashboard", guildId: dashMatch[1], tab: "home" };
  }
  const portalMatch = pathname.match(/^\/portal\/(\d{17,20})$/);
  if (portalMatch) {
    return { view: "member", guildId: portalMatch[1] };
  }
  const docsMatch = pathname.match(/^\/docs\/([a-z0-9-]+)$/i);
  if (docsMatch) {
    return { view: "docs", guildId: null, docsSlug: docsMatch[1].toLowerCase() };
  }
  if (pathname === "/about") {
    return { view: "about", guildId: null };
  }
  if (pathname === "/status") {
    return { view: "status", guildId: null };
  }
  if (pathname === "/pricing") {
    return { view: "pricing", guildId: null };
  }
  if (pathname === "/docs") {
    return { view: "docs", guildId: null, docsSlug: "getting-started" };
  }
  if (pathname === "/portal") {
    return { view: "member", guildId: null };
  }
  if (pathname === "/servers") {
    return { view: "servers", guildId: null };
  }
  if (pathname === "/terms") {
    return { view: "terms", guildId: null };
  }
  if (pathname === "/privacy") {
    return { view: "privacy", guildId: null };
  }
  if (pathname === "/cookies") {
    return { view: "cookies", guildId: null };
  }

  const qView = params.get("view");
  const qGuild = params.get("guild");
  const qAuth = params.get("authenticated");
  if (qView || qGuild || qAuth) {
    return { view: qView || "servers", guildId: qGuild };
  }

  if (pathname === "/") {
    return { view: "landing", guildId: null };
  }

  return { view: "not_found", path: pathname, guildId: null };
}

export default function App() {
  const toast = useToast();
  const [notFoundPath, setNotFoundPath] = useState("");
  const [weatherMode, setWeatherMode] = useState("auto");
  const [screen, setScreen] = useState(() => {
    const initial = parseRouteFromLocation();
    if (initial.view === "activity") return "activity";
    if (initial.view === "terms") return "terms";
    if (initial.view === "privacy") return "privacy";
    if (initial.view === "cookies") return "cookies";
    if (initial.view === "docs") return "docs";
    if (initial.view === "pricing") return "pricing";
    if (initial.view === "about") return "about";
    if (initial.view === "status") return "status";
    if (initial.view === "not_found") return "not_found";
    if (initial.view === "servers" || initial.view === "dashboard" || initial.view === "member") {
      return "loading";
    }
    return "landing";
  });
  const [dashboardInitialTab, setDashboardInitialTab] = useState(() => {
    const initial = parseRouteFromLocation();
    return initial.tab || "home";
  });
  const [docsSlug, setDocsSlug] = useState(() => {
    const initial = parseRouteFromLocation();
    return initial.docsSlug || "getting-started";
  });
  const [session, setSession] = useState(null);
  const [selectedServer, setSelectedServer] = useState(null);
  const [installingId, setInstallingId] = useState(null);
  const [refreshingGuilds, setRefreshingGuilds] = useState(false);

  const fetchSessionAndRoute = useCallback(async (desiredView = null, desiredGuildId = null, desiredTab = "home") => {
    try {
      const data = await apiRequest("/api/session", { timeoutMs: 10000 });
      if (!data.authenticated) {
        if (desiredView && desiredView !== "landing" && desiredView !== "pricing") {
          window.location.href = "/auth/discord";
          return;
        }
        setSession(null);
        setScreen(desiredView === "pricing" ? "pricing" : "landing");
        return;
      }

      setSession(data);
      if (desiredView === "pricing") {
        setScreen("pricing");
        return;
      }
      const guilds = data.guilds || [];

      if (desiredGuildId) {
        const match = guilds.find((g) => g.id === desiredGuildId);
        if (match) {
          setSelectedServer(match);
          if (desiredView === "member" && match.installed) {
            window.history.replaceState({}, "", `/portal/${match.id}`);
            setScreen("member");
            return;
          }
          if (match.canManage && match.installed) {
            try {
              sessionStorage.setItem("fa_last_guild_id", match.id);
            } catch {}
            const nextTab = desiredTab === "premium" ? "premium" : "home";
            const search = typeof window !== "undefined" ? window.location.search : "";
            const nextPath = nextTab === "premium" ? `/dashboard/${match.id}/premium${search}` : `/dashboard/${match.id}${search}`;
            setDashboardInitialTab(nextTab);
            window.history.replaceState({}, "", nextPath);
            setScreen("dashboard");
            return;
          }
          if (match.installed) {
            window.history.replaceState({}, "", `/portal/${match.id}`);
            setScreen("member");
            return;
          }
        }
      }

      if (desiredView === "member") {
        const firstInstalled = guilds.find((g) => g.installed);
        if (firstInstalled) {
          setSelectedServer(firstInstalled);
          window.history.replaceState({}, "", `/portal/${firstInstalled.id}`);
          setScreen("member");
          return;
        }
      }

      if (
        desiredView === "servers" ||
        desiredView === "dashboard" ||
        desiredView === "member"
      ) {
        window.history.replaceState({}, "", "/servers");
        setScreen("servers");
        return;
      }

      setScreen("landing");
    } catch (error) {
      console.error("Session restore error:", error);
      setScreen(desiredView === "pricing" ? "pricing" : "landing");
    }
  }, []);

  useEffect(() => {
    const initialSettings = loadWebSettings();
    applyWebSettings(initialSettings);
    setWeatherMode(initialSettings.weather || "auto");
    const syncWeather = (ev) => {
      setWeatherMode(ev?.detail?.weather || loadWebSettings().weather || "auto");
    };
    window.addEventListener("fa-web-settings-change", syncWeather);
    window.addEventListener("storage", syncWeather);
    return () => {
      window.removeEventListener("fa-web-settings-change", syncWeather);
      window.removeEventListener("storage", syncWeather);
    };
  }, []);

  useEffect(() => {
    const publicScreens = new Set([
      "landing",
      "about",
      "status",
      "pricing",
      "docs",
      "terms",
      "privacy",
      "cookies",
      "not_found",
    ]);
    const isPublic = publicScreens.has(screen);
    document.documentElement.classList.toggle("no-scrollbar", isPublic);
    document.body.classList.toggle("no-scrollbar", isPublic);
  }, [screen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get("auth");
    if (!authStatus) return;
    if (authStatus === "cancelled") {
      toast?.push?.("Discord sign-in was cancelled", "No changes were made. Sign in whenever you're ready.");
    } else if (authStatus === "error") {
      toast?.push?.("Discord sign-in failed", "Authorization could not be completed. Please try again.");
    }
    params.delete("auth");
    params.delete("reason");
    const qs = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  }, [toast]);

  useEffect(() => {
    const onPageShow = async (event) => {
      const route = parseRouteFromLocation();
      const isProtected = route.view === "dashboard" || route.view === "servers" || route.view === "member";
      if (!isProtected) return;
      const hasCsrf = typeof document !== "undefined" && document.cookie.includes("fa_csrf=");
      if (event.persisted || !hasCsrf) {
        try {
          const data = await apiRequest("/api/session", { timeoutMs: 6000 });
          if (!data?.authenticated) {
            setSession(null);
            setSelectedServer(null);
            window.location.replace("/");
          }
        } catch {
          window.location.replace("/");
        }
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    const initial = parseRouteFromLocation();
    if (initial.view === "activity") {
      setScreen("activity");
      return;
    }
    if (initial.view === "pricing") {
      setScreen("pricing");
      fetchSessionAndRoute("pricing");
      return;
    }
    if (initial.view === "docs") {
      setDocsSlug(initial.docsSlug || "getting-started");
      setScreen("docs");
      return;
    }
    if (initial.view === "terms" || initial.view === "privacy" || initial.view === "about" || initial.view === "status") {
      setScreen(initial.view);
      return;
    }
    if (initial.view === "not_found") {
      setNotFoundPath(initial.path || "");
      setScreen("not_found");
      return;
    }
    if (initial.view === "servers" || initial.view === "dashboard" || initial.view === "member") {
      fetchSessionAndRoute(initial.view, initial.guildId, initial.tab || "home");
    } else {
      setScreen("landing");
    }
  }, [fetchSessionAndRoute]);

  useEffect(() => {
    const onPopState = () => {
      const route = parseRouteFromLocation();
      if (route.view === "activity") {
        setScreen("activity");
        return;
      }
      if (route.view === "pricing") {
        setScreen("pricing");
        return;
      }
      if (route.view === "docs") {
        setDocsSlug(route.docsSlug || "getting-started");
        setScreen("docs");
        return;
      }
      if (route.view === "terms" || route.view === "privacy" || route.view === "about" || route.view === "status") {
        setScreen(route.view);
        return;
      }
      if (route.view === "not_found") {
        setNotFoundPath(route.path || "");
        setScreen("not_found");
        return;
      }
      if (route.view === "landing") {
        setScreen("landing");
        return;
      }
      fetchSessionAndRoute(route.view, route.guildId, route.tab || "home");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [fetchSessionAndRoute]);

  async function refreshGuilds() {
    try {
      setRefreshingGuilds(true);
      const res = await apiRequest("/api/guilds/refresh", { method: "POST", timeoutMs: 12000 });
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

  function selectAdmin(server, initialTab = "home") {
    const nextTab = initialTab === "premium" ? "premium" : "home";
    setSelectedServer(server);
    setDashboardInitialTab(nextTab);
    try {
      sessionStorage.setItem("fa_last_guild_id", server.id);
    } catch {}
    window.history.pushState(
      {},
      "",
      nextTab === "premium" ? `/dashboard/${server.id}/premium` : `/dashboard/${server.id}`
    );
    setScreen("dashboard");
  }

  function selectMember(server) {
    setSelectedServer(server);
    window.history.pushState({}, "", `/portal/${server.id}`);
    setScreen("member");
  }

  function navigateToServers() {
    window.history.pushState({}, "", "/servers");
    setScreen("servers");
  }

  function navigateToLanding() {
    window.history.pushState({}, "", "/");
    setScreen("landing");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigateToPricing() {
    window.history.pushState({}, "", "/pricing");
    setScreen("pricing");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigateToLegal(type) {
    const target = type === "privacy" ? "privacy" : type === "cookies" ? "cookies" : "terms";
    window.history.pushState({}, "", `/${target}`);
    setScreen(target);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigateToDocs(slug = "getting-started") {
    const clean = slug || "getting-started";
    setDocsSlug(clean);
    window.history.pushState({}, "", `/docs/${clean}`);
    setScreen("docs");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigateToPath(path = "/") {
    const clean = typeof path === "string" ? path : "/";
    if (clean === "/pricing") return navigateToPricing();
    if (clean === "/terms") return navigateToLegal("terms");
    if (clean === "/privacy") return navigateToLegal("privacy");
    if (clean === "/cookies") return navigateToLegal("cookies");
    if (clean === "/about") {
      window.history.pushState({}, "", "/about");
      setScreen("about");
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (clean === "/status") {
      window.history.pushState({}, "", "/status");
      setScreen("status");
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (clean.startsWith("/docs")) {
      const slug = clean.replace(/^\/docs\/?/, "") || "getting-started";
      return navigateToDocs(slug);
    }
    if (clean === "/servers") {
      setScreen("loading");
      fetchSessionAndRoute("servers");
      return;
    }
    return navigateToLanding();
  }

  const handleOpenDashboard = () => {
    setScreen("loading");
    fetchSessionAndRoute("servers");
  };

  function logout() {
    setSession(null);
    setSelectedServer(null);
    window.location.replace("/auth/logout");
  }

  const routeKey = `${screen}:${docsSlug}:${selectedServer?.id || ""}:${dashboardInitialTab}`;

  const renderScreen = () => {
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
          <ActivityArcade />
        </Suspense>
      );
    }

    if (screen === "loading") {
      return <SplashLoader />;
    }

    if (screen === "not_found") {
      return <NotFoundPage path={notFoundPath} onHome={navigateToLanding} />;
    }

    if (screen === "about") {
      return <AboutPage onNavigate={navigateToPath} onDashboard={handleOpenDashboard} />;
    }

    if (screen === "status") {
      return <StatusPage onNavigate={navigateToPath} onDashboard={handleOpenDashboard} />;
    }

    if (screen === "pricing") {
      return (
        <PricingPage
          session={session}
          onBack={navigateToLanding}
          onNavigate={navigateToPath}
          onDashboard={handleOpenDashboard}
          onOpenServerPremium={(srv) => selectAdmin(srv, "premium")}
          onLogin={() => {
            window.location.href = "/auth/discord";
          }}
        />
      );
    }

    if (screen === "docs") {
      let rememberedGuild = selectedServer?.id || null;
      if (!rememberedGuild) {
        try {
          rememberedGuild = sessionStorage.getItem("fa_last_guild_id");
        } catch {}
      }
      return (
        <DocsPage
          activeSlug={docsSlug}
          lastGuildId={rememberedGuild}
          onSelectSlug={navigateToDocs}
          onBackHome={(p) => (typeof p === "string" ? navigateToPath(p) : navigateToLanding())}
          onBackDashboard={(guildId) => {
            setScreen("loading");
            fetchSessionAndRoute("dashboard", guildId);
          }}
        />
      );
    }

    if (screen === "terms" || screen === "privacy" || screen === "cookies") {
      return (
        <LegalPage
          type={screen}
          onBackHome={(p) => (typeof p === "string" ? navigateToPath(p) : navigateToLanding())}
          onSwitchType={navigateToLegal}
        />
      );
    }

    if (screen === "landing") {
      return (
        <LandingPage
          onAddToDiscord={() => {
            window.location.href = "/auth/install?return_to=home";
          }}
          onDashboard={handleOpenDashboard}
          onNavigateLegal={navigateToLegal}
          onNavigatePricing={navigateToPricing}
          onNavigate={navigateToPath}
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
          onBack={navigateToLanding}
          onSelectAdmin={selectAdmin}
          onSelectMember={selectMember}
          onInstall={installBot}
          onLogout={logout}
          onNavigateLegal={navigateToLegal}
        />
      );
    }

    if (screen === "member" && selectedServer) {
      return (
        <MemberPortal
          server={selectedServer}
          guilds={session?.guilds || []}
          user={session?.user}
          onSelectMember={selectMember}
          onBackToServers={navigateToServers}
          onSwitchToAdmin={() => selectAdmin(selectedServer)}
          onLanding={navigateToLanding}
          onLogout={logout}
        />
      );
    }

    if (screen === "dashboard" && selectedServer) {
      return (
        <DashboardShell
          server={selectedServer}
          guilds={session?.guilds || []}
          user={session?.user}
          initialTab={dashboardInitialTab}
          onSelectServer={(srv) => selectAdmin(srv, "home")}
          onInstallBot={installBot}
          onSwitchServer={navigateToServers}
          onLanding={navigateToLanding}
          onSwitchToMember={() => selectMember(selectedServer)}
          onLogout={logout}
        />
      );
    }

    return null;
  };

  return (
    <>
      <ScrollToTop routeKey={routeKey} />
      {screen !== "activity" && (
        <WeatherCanvas
          mode={resolveEffectiveWeather(weatherMode)}
          hideOnHero={screen === "landing"}
        />
      )}
      {renderScreen()}
    </>
  );
}
