// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingHeader } from "./LandingHeader";
import { LocaleProvider } from "../../hooks/useLocale";

const copy = {
  navHow: "How it works",
  navFeatures: "Features",
  navAudience: "Use cases",
  navFaq: "FAQ",
  navLogin: "Log in",
  navStart: "Get started",
};
let host: HTMLDivElement;
let root: Root;
let desktop: MediaQueryList;
const onNavigate = vi.fn();
const onAuth = vi.fn();
const onToggleTheme = vi.fn();
const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (element) => element.textContent === text,
  )!;
const toggle = () =>
  host.querySelector<HTMLButtonElement>(
    '[aria-controls="landing-navigation-panel"]',
  )!;
const panel = () =>
  host.querySelector<HTMLElement>("#landing-navigation-panel")!;
const click = (element: HTMLElement) => act(() => element.click());

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  desktop = Object.assign(new EventTarget(), {
    matches: false,
    media: "(min-width: 1280px)",
  }) as MediaQueryList;
  vi.stubGlobal("matchMedia", () => desktop);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <LocaleProvider>
        <LandingHeader
          locale="en"
          isDark={false}
          copy={copy}
          onNavigate={onNavigate}
          onAuth={onAuth}
          onToggleTheme={onToggleTheme}
        />
      </LocaleProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("landing header navigation", () => {
  it("renders the configured desktop and mobile navigation without hidden FAQ targets", () => {
    click(toggle());

    const desktopLabels = Array.from(
      host.querySelectorAll(".landing-header-desktop-nav button"),
      (element) => element.textContent,
    );

    const mobileLabels = Array.from(
      panel().querySelectorAll(".landing-header-mobile-nav button"),
      (element) => element.textContent,
    );

    expect(desktopLabels).toEqual(["How it works", "Features"]);

    expect(mobileLabels).toEqual(["How it works", "Features", "Use cases"]);

    expect(desktopLabels).not.toContain("FAQ");
    expect(mobileLabels).not.toContain("FAQ");
  });

  it.each([
    ["How it works", "how-it-works"],
    ["Features", "features"],
    ["Use cases", "audience"],
  ])(
    "closes after navigating to %s with the existing anchor",
    (label, anchor) => {
      expect(toggle().getAttribute("aria-expanded")).toBe("false");
      click(toggle());
      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      click(
        Array.from(panel().querySelectorAll("button")).find(
          (element) => element.textContent === label,
        )!,
      );
      expect(onNavigate).toHaveBeenCalledWith(anchor);
      expect(panel().dataset.open).toBe("false");
      expect(document.activeElement).toBe(toggle());
    },
  );

  it("closes on Escape and returns focus to the toggle", () => {
    click(toggle());
    act(() =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(panel().dataset.open).toBe("false");
    expect(document.activeElement).toBe(toggle());
  });

  it("keeps internal interactions open and closes on outside pointer or focus", () => {
    click(toggle());
    click(host.querySelector<HTMLButtonElement>(".landing-header-theme")!);
    expect(onToggleTheme).toHaveBeenCalledOnce();
    expect(panel().dataset.open).toBe("true");
    act(() =>
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      ),
    );
    expect(panel().dataset.open).toBe("false");
    click(toggle());
    act(() =>
      document.body.dispatchEvent(new FocusEvent("focusin", { bubbles: true })),
    );
    expect(panel().dataset.open).toBe("false");
  });

  it("preserves login and signup callbacks and closes before opening auth", () => {
    click(toggle());
    click(button("Log in"));
    expect(onAuth).toHaveBeenLastCalledWith("login");
    expect(panel().dataset.open).toBe("false");
    click(toggle());
    click(button("Get started"));
    expect(onAuth).toHaveBeenLastCalledWith("signup");
    expect(panel().dataset.open).toBe("false");
  });

  it("keeps language selection working and lets the picker handle the first Escape", () => {
    click(toggle());
    const picker = host.querySelector<HTMLButtonElement>(
      '[aria-haspopup="menu"]',
    )!;
    click(picker);
    act(() =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(picker.getAttribute("aria-expanded")).toBe("false");
    expect(panel().dataset.open).toBe("true");
    expect(document.activeElement).toBe(picker);
    click(picker);
    click(
      host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')[2],
    );
    expect(picker.textContent).toContain("RU");
    expect(panel().dataset.open).toBe("true");
  });

  it("clears the mobile open state when resizing to desktop", () => {
    click(toggle());
    act(() => panel().querySelector<HTMLButtonElement>("nav button")!.focus());
    Object.assign(desktop, { matches: true });
    act(() => desktop.dispatchEvent(new Event("change")));
    expect(panel().dataset.open).toBe("false");
    expect(document.activeElement).toBe(
      host.querySelector(".landing-header-desktop-nav button"),
    );
  });
});
