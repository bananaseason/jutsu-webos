import { useEffect, useRef, useState } from "preact/hooks";
import type { AnimeCard, CatalogFilters, ErrorCode } from "../../../shared/types";
import { engine, FocusZone } from "../focus";
import { t } from "../i18n/ru";
import { nav } from "../nav";
import { call, isServiceError } from "../platform/bridge";
import { useKeys } from "../ui/hooks";
import { Chip } from "../ui/Button";
import { queryOfCard } from "../art";
import { PosterCard } from "../ui/Cards";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Feedback";
import { Grid } from "../ui/Grid";
import { catalogParams, EMPTY_SEL, isFiltered, multiLabel, orderLabel, withOrder } from "./catalog-model";
import type { CatalogSel } from "./catalog-model";
import { FilterPopup } from "./FilterPopup";
import { cardYear, EmptyNote } from "./parts";
import "../styles/screens-search.css";
import "../styles/screens-catalog.css";

type PopupName = "genres" | "types" | "years" | "order";

interface Loaded {
  items: AnimeCard[];
  page: number;
  hasMore: boolean;
}

/** kept while the app runs: filters, loaded pages and the filter lists (a Back from an anime page restores them) */
let memory: { sel: CatalogSel; data: Loaded; filters: CatalogFilters | null } | null = null;

/** tests: start from an empty catalogue */
export function forgetCatalog(): void {
  memory = null;
}

export function Catalog() {
  const [sel, setSel] = useState<CatalogSel>(memory ? memory.sel : EMPTY_SEL);
  const [data, setData] = useState<Loaded>(memory ? memory.data : { items: [], page: 0, hasMore: true });
  const [filters, setFilters] = useState<CatalogFilters | null>(memory ? memory.filters : null);
  const [status, setStatus] = useState<"loading" | "ok" | "error">(
    memory && memory.data.page > 0 ? "ok" : "loading",
  );
  const [moreBusy, setMoreBusy] = useState(false);
  const [err, setErr] = useState<ErrorCode>("network");
  const [popup, setPopupState] = useState<{ name: PopupName; left: number } | null>(null);
  const restored = useRef(!!memory && memory.data.items.length > 0);
  const seq = useRef(0);
  const live = useRef({ sel, data, filters });
  live.current = { sel, data, filters };
  const alive = useRef(true);

  const defaultOrder = filters && filters.orders.length ? filters.orders[0].key : undefined;

  const fetchPage = (s: CatalogSel, page: number) => {
    const my = ++seq.current;
    if (page === 1) setStatus("loading");
    else setMoreBusy(true);
    call(
      "catalog",
      catalogParams(s, page, live.current.filters ? live.current.filters.orders[0].key : undefined),
    ).then(
      (r) => {
        if (!alive.current || my !== seq.current) return;
        setMoreBusy(false);
        setStatus("ok");
        if (page === 1) setData({ items: r.items, page: r.page || 1, hasMore: r.hasMore });
        else {
          const have: Record<string, boolean> = {};
          for (const c of live.current.data.items) have[c.slug] = true;
          setData({
            items: live.current.data.items.concat(r.items.filter((c) => !have[c.slug])),
            page: r.page || page,
            hasMore: r.hasMore,
          });
        }
      },
      (e) => {
        if (!alive.current || my !== seq.current) return;
        setMoreBusy(false);
        if (page === 1) {
          setErr(isServiceError(e) ? e.code : "network");
          setStatus("error");
        }
      },
    );
  };

  useEffect(() => {
    alive.current = true;
    if (!restored.current) fetchPage(sel, 1);
    if (!filters) {
      call("filters").then(
        (f) => {
          if (alive.current) setFilters(f);
        },
        () => undefined,
      );
    }
    return () => {
      alive.current = false;
      memory = { sel: live.current.sel, data: live.current.data, filters: live.current.filters };
    };
  }, []);

  // Green key on this screen: back to the first chip
  useKeys((k) => {
    if (k.key !== "green") return false;
    engine.focus("c-genre");
    return true;
  });

  // offline: the retry is what the viewer needs first, not the chips (UX: initial focus on «Повторить»)
  const errorShown = status === "error" && data.items.length === 0;
  useEffect(() => {
    if (errorShown) engine.focus("catalog-err-primary");
  }, [errorShown]);

  const apply = (next: CatalogSel) => {
    setSel(next);
    setData({ items: [], page: 0, hasMore: true });
    fetchPage(next, 1);
  };

  const loadMore = () => {
    const d = live.current.data;
    if (status !== "ok" || !d.hasMore || moreBusy) return;
    fetchPage(live.current.sel, d.page + 1);
  };

  const f = filters;
  const optionsOf = (name: PopupName) =>
    !f
      ? []
      : name === "genres"
        ? f.genres
        : name === "types"
          ? f.types
          : name === "years"
            ? f.years
            : f.orders;
  const popupTitle = (name: PopupName) =>
    t(
      name === "genres"
        ? "filter.genre"
        : name === "types"
          ? "filter.type"
          : name === "years"
            ? "filter.year"
            : "filter.order",
    );
  const chip = (name: PopupName, id: string, text: string, active: boolean, first?: boolean) => (
    <Chip
      id={id}
      class="catalog-chip"
      selected={active}
      autoFocus={first && !restored.current && !showsError}
      onEnter={() => {
        // the popup opens right under its chip
        const el = document.querySelector('[data-fid="' + id + '"]');
        if (f) setPopupState({ name, left: el ? el.getBoundingClientRect().left : 0 });
      }}
    >
      {text}
    </Chip>
  );

  const showsError = status === "error" && data.items.length === 0;

  let body;
  if (showsError) {
    body = (
      <ErrorState id="catalog-err" code={err} onRetry={() => fetchPage(sel, 1)} onBack={() => nav.back()} />
    );
  } else if (status === "loading" && data.items.length === 0) {
    body = <Skeleton kind="poster" count={16} class="catalog-sk" />;
  } else if (data.items.length === 0) {
    body = (
      <EmptyNote
        id="catalog-empty"
        title={t("catalogue.empty")}
        actionLabel={isFiltered(sel) ? t("filter.reset") : undefined}
        onAction={() => apply(EMPTY_SEL)}
        leave={["up"]}
      />
    );
  } else {
    body = (
      <Grid
        id="catalog-grid"
        class="catalog-grid"
        items={data.items}
        columns={8}
        cellWidth={216}
        cellHeight={448}
        lazy={data.items.length > 240}
        hasMore={data.hasMore}
        onNearEnd={loadMore}
        getKey={(c) => c.slug}
        zone={{ leave: ["up", "down"] }}
        footer={
          moreBusy ? (
            <div class="grid-footer">{t("catalogue.loading_more")}</div>
          ) : !data.hasMore ? (
            <div class="grid-footer">{t("catalogue.end")}</div>
          ) : null
        }
        renderItem={(c) => (
          <PosterCard
            id={"c-" + c.slug}
            title={c.title}
            poster={c.poster}
            art={queryOfCard(c)}
            label={cardYear(c)}
            onEnter={() => nav.push("anime", { slug: c.slug })}
          />
        )}
      />
    );
  }

  return (
    <div class="catalog">
      <FocusZone id="catalog-chips" kind="row" leave={["up", "down"]}>
        <div class="catalog-chips">
          {chip(
            "genres",
            "c-genre",
            t("filter.genre") + ": " + multiLabel(f ? f.genres : [], sel.genres, t("filter.all")),
            sel.genres.length > 0,
            true,
          )}
          {chip(
            "types",
            "c-type",
            t("filter.type") + ": " + multiLabel(f ? f.types : [], sel.types, t("filter.all")),
            sel.types.length > 0,
          )}
          {chip(
            "years",
            "c-year",
            t("filter.year") + ": " + multiLabel(f ? f.years : [], sel.years, t("filter.all")),
            sel.years.length > 0,
          )}
          {chip(
            "order",
            "c-order",
            t("filter.order") + ": " + (orderLabel(f, sel.order) || t("filter.order_default")),
            sel.order !== "",
          )}
          {isFiltered(sel) ? (
            <Chip id="c-reset" onEnter={() => apply(EMPTY_SEL)}>
              {t("filter.reset")}
            </Chip>
          ) : null}
        </div>
      </FocusZone>
      <div class="catalog-body">{body}</div>
      {popup && f ? (
        <FilterPopup
          title={popupTitle(popup.name)}
          options={optionsOf(popup.name)}
          selected={popup.name === "order" ? [sel.order || (defaultOrder as string)] : sel[popup.name]}
          multi={popup.name !== "order"}
          left={popup.left}
          onClose={() => setPopupState(null)}
          onApply={(keys) => {
            if (popup.name === "order") apply(withOrder(sel, keys[0], defaultOrder));
            else apply({ ...sel, [popup.name]: keys });
          }}
        />
      ) : null}
    </div>
  );
}
