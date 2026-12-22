import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n";
import type { MixViewData } from "@/lib/mix/view";
import { showcaseViewData } from "@/lib/showcase/evening";
import { MixView, type MixState } from "./mix-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("@/lib/mix/actions", () => ({}));
vi.mock("@/lib/demo/actions", () => ({}));
vi.mock("@/lib/discord/actions", () => ({ moveMixDiscordPlayers: vi.fn() }));

let base: MixViewData;
beforeAll(async () => {
  const data = await showcaseViewData();
  delete data.showcase;
  base = {
    ...data,
    mix: { ...data.mix, number: 5, title: "Wednesday, start 21:00" },
    lobbyCount: 10,
    variants: data.variants.map((v) => ({ ...v, id: `v${v.number}` })),
    viewerCanVote: true,
    viewerIsAdmin: false,
    chosenVariantNumber: 2,
    faceitClubUrl: "https://www.faceit.com/en/clubs/x",
  };
});

const render = (state: MixState, extra: Partial<MixViewData> = {}) =>
  renderToStaticMarkup(
    I18nProvider({
      lang: "en",
      children: createElement(MixView, {
        state,
        data: { ...base, ...extra },
        groupSlug: "crew",
      }),
    }),
  );
const h1 = (html: string) => /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1];

describe("real mix page", () => {
  it("keeps the admin's title in every state instead of the generation time", () => {
    for (const state of ["balancing", "voting", "locked", "played"] as const)
      expect(h1(render(state))).toBe("Wednesday, start 21:00");
    expect(render("voting")).toContain("Mix #5");
  });

  it("opens on the viewer's own vote and marks it", () => {
    const html = render("voting");
    expect(html).toMatch(/id="variants-tab-2"[^>]*aria-selected="true"/);
    expect(html).toContain("Your Vote: Variant 2");
    expect(html).not.toContain("Move Vote to");
    expect(html.match(/, your vote/g)).toHaveLength(1);
  });

  it("tells a player their team once the lineup is locked, with the club in the action bar", () => {
    const me = base.mix.meId;
    const team = base.variants[1].teamA.includes(me) ? "A" : "B";
    const html = render("locked");
    expect(html).toContain(`You play in Team ${team}`);
    expect(html).toMatch(/fixed inset-x-0.*clubs\/x/);
  });

  it("does not mistake the first player for a guest", () => {
    const guest = { viewerCanVote: false };
    expect(render("locked", guest)).not.toContain("You play in Team");
    const voting = render("voting", guest);
    expect(voting).toContain('aria-selected="true"');
    expect(voting).not.toContain('aria-pressed="true"');
    expect(voting).not.toContain("fixed inset-x-0");
  });

  it("offers a score correction to admins on an editable map only", () => {
    const map = {
      id: "m1",
      map: "1. Mirage",
      mapName: "Mirage",
      a: 13,
      b: 1,
      lines: [],
    };
    const show = (editable: boolean, viewerIsAdmin: boolean) =>
      renderToStaticMarkup(
        I18nProvider({
          lang: "en",
          children: createElement(MixView, {
            state: "played",
            data: {
              ...base,
              viewerIsAdmin,
              result: { maps: [{ ...map, editable }], source: "manual" },
            },
            groupSlug: "crew",
            initialPick: 1,
          }),
        }),
      );
    expect(show(true, true)).toContain("Correct this result");
    expect(show(true, false)).not.toContain("Correct this result");
    expect(show(false, true)).not.toContain("Correct this result");
  });
});
