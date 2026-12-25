// =============================================================================
// v2/index.d.ts — Glassparency 2.0 types
// =============================================================================
// Two halves:
//   1. 2.0's own controls (Apple iOS 27 parity), declared here.
//   2. Glassparency 1.5's whole API, kept on the 2.0 engine (v2/legacy):
//      typed by 1.5's own declarations (../npm/index.d.ts), re-exported under
//      the names 2.0 gives them — 1.5's versions of controls 2.0 rebuilt carry
//      a 15 suffix (GlassSwitch15, Glass15, useGlass15…).
// Every control takes the usual HTML attributes of its root element on top of
// the props listed (they go to that element).
// =============================================================================
import type { CSSProperties, ForwardRefExoticComponent, ReactElement, ReactNode, RefAttributes, RefObject } from 'react';
import type { GlassCustomShape } from '../npm/index';

// --- Shared -----------------------------------------------------------------------
export type GlassScheme = 'light' | 'dark';
/** A colour: any CSS colour, or one per scheme. */
export type GlassColour = string | { light: string; dark: string };
/** Apple's named tints, or any CSS colour. */
export type GlassTintName = 'blue' | 'green' | 'red' | 'orange' | 'yellow' | 'pink' | 'purple' | 'teal' | 'indigo' | 'gray' | (string & {});
/**
 * OUR squish & stretch (from 1.5): false / 0 / null = off, true = the button
 * tuning, a preset name, or the numbers themselves.
 */
export type GlassSquish =
  | boolean
  | null
  | 0
  | 'button'
  | 'iconButton'
  | 'checkbox'
  | 'textField'
  | 'clearButton'
  | 'tabBar'
  | 'segmented'
  | 'stepper'
  | 'off'
  | { squish?: number; squishGrow?: number; squishPull?: number; squishBounce?: number };
/** Per-control fine tuning (the lab's knobs): numbers and lens overrides. Rarely needed. */
export type GlassTune = Record<string, unknown>;
type Rest = Record<string, unknown> & { style?: CSSProperties; className?: string };
type Icon = { src: string; w?: number; h?: number };
/** The engine's lens options (v2/engine/attachGlass.js). */
export type GlassLens = Record<string, unknown>;

// --- Config -------------------------------------------------------------------------
/**
 * The 2.0 config: SwiftUI's modifiers as data. 1.5-layout blocks (defaults /
 * groups / themes / global / looks) are accepted too: they configure the 1.5
 * controls (v2/legacy).
 */
export interface GlassConfig {
  colorScheme?: GlassScheme | 'automatic';
  tint?: GlassColour;
  controlSize?: 'mini' | 'small' | 'regular' | 'large' | 'extraLarge';
  glass?: { variant?: 'regular' | 'clear' | 'identity'; tint?: GlassColour; shape?: 'capsule' | 'circle' | 'rect'; cornerRadius?: number };
  controls?: Record<string, Record<string, unknown>>;
  /** 1.5 layout (for the 1.5 controls). */
  defaults?: Record<string, unknown>;
  groups?: Record<string, Record<string, unknown>>;
  themes?: Record<string, unknown>;
  global?: Record<string, unknown>;
  looks?: Record<string, unknown>;
  [key: string]: unknown;
}
export declare const GLASS_SCHEMA: Record<string, unknown>;
export declare const GLASS_STATE_KEYS: string[];
export declare const LOOK_NAMES: ['clear', 'frosted', 'tinted', 'smoke'];
export declare const GLASS_LOOKS: typeof LOOK_NAMES;
export declare const DEFAULT_LOOK_COLOR: string;
export declare function configureGlass(config: GlassConfig | null, options?: { replace?: boolean }): void;
export declare function addGlassPresets(config: GlassConfig): () => void;
export declare function applyGlassLook(name: 'clear' | 'frosted' | 'tinted' | 'smoke' | null, options?: { color?: string }): void;
export declare function getGlassLook(): { name: string; color: string } | null;
export declare function getGlassConfig(): GlassConfig;
export declare function checkGlassConfig(config: GlassConfig): GlassConfig;
/**
 * 2.0: resolveGlass(control, props?, { provider?, dark? }) — a 2.0 control's settings.
 * 1.5.3: resolveGlass(group, props?, state?) — a config group's glass props. Which one: 2.0's
 * when the third argument has provider / dark, or the name is 2.0-only ('glass', toggle, slider,
 * tabView, progressView); otherwise 1.5.3's. resolveGlass15 is always 1.5.3's.
 */
export declare function resolveGlass(name: string, props?: Record<string, unknown>, options?: { provider?: GlassConfig; dark?: boolean } | Record<string, boolean>): Record<string, unknown>;
export declare function resolveGlass15(group: string, props?: Record<string, unknown>, state?: Record<string, boolean>): Record<string, unknown>;
export declare function subscribeGlassConfig(fn: () => void): () => void;

// --- Provider ------------------------------------------------------------------------
export interface GlassProviderProps {
  /** Light / dark (default: the config's colorScheme, else the page's). */
  scheme?: GlassScheme;
  config?: GlassConfig;
  /** What the glass refracts: an element or a selector (default: the page). */
  root?: Element | string | null;
  /** Called once the first picture of the page is ready. */
  ready?: () => void;
  children?: ReactNode;
}
export declare function GlassProvider(props: GlassProviderProps): ReactElement;
export declare function useGlassScheme(): GlassScheme;
export declare function useGlassDark(): boolean;
export declare function useGlassSettings(control: string, props?: Record<string, unknown>): Record<string, unknown>;

// --- Glass on any element --------------------------------------------------------------
export interface GlassHostHandle {
  (): void;
  drive(step: (dt: number) => boolean): () => void;
  touch(): void;
  repaint(): void;
  opacity(a: number): void;
  set(partial: GlassLens): void;
}
export declare function useGlassHost(ref: RefObject<HTMLElement | null>, lens: GlassLens, deps?: unknown[]): RefObject<GlassHostHandle | null>;
export declare function mergeLens(base: GlassLens, over?: GlassLens): GlassLens;

// A custom glass outline (engine change 13): 1.5.3's own GlassCustomShape type — { path, viewBox?,
// fillRule?, fit? } | { svg: '<svg…>' markup, fit? } | { text: string | true }. It fills the box.
// (2.0's GlassEffect / GlassText take svg as markup; an SVGElement / 'child' is 1.5.3's useGlass15.)
export type GlassEffectProps = Rest & {
  /** SwiftUI .glassEffect(.regular | .clear | .identity). */
  variant?: 'regular' | 'clear' | 'identity';
  tint?: GlassColour;
  /** A named shape, or any outline (SwiftUI .glassEffect(in: Path)). */
  shape?: 'capsule' | 'circle' | 'rect' | GlassCustomShape;
  cornerRadius?: number;
  width?: number;
  height?: number;
  radius?: number;
  large?: boolean;
  tune?: GlassLens;
  squish?: GlassSquish;
  children?: ReactNode;
};
export declare const GlassEffect: ForwardRefExoticComponent<GlassEffectProps & RefAttributes<HTMLDivElement>>;
/** 2.0's <Glass> = GlassEffect (1.5's <Glass group> is Glass15). */
export declare const Glass: typeof GlassEffect;
export declare function useGlass(ref: RefObject<HTMLElement | null>, a?: unknown, b?: unknown): void;
export declare function glassEffectLens(dark: boolean, options?: { variant?: string; tint?: GlassColour; large?: boolean }, over?: GlassLens): GlassLens;
/** Text made of glass (engine change 13). With 1.5's `group` / `glass` props it is 1.5.3's GlassText (GlassText15). */
export declare const GlassText: ForwardRefExoticComponent<
  Rest & { as?: string; variant?: 'regular' | 'clear'; tint?: GlassColour; large?: boolean; tune?: GlassLens; group?: string; glass?: Record<string, unknown>; children?: ReactNode } & RefAttributes<HTMLElement>
>;
/** The custom outline in a shape prop, or undefined for the named shapes. */
export declare function customShapeOf(shape: unknown): GlassCustomShape | undefined;
export declare const GlassCard: ForwardRefExoticComponent<Rest & { tune?: GlassTune; squish?: GlassSquish; children?: ReactNode } & RefAttributes<HTMLDivElement>>;

// --- Controls -----------------------------------------------------------------------------
export declare const GlassSwitch: ForwardRefExoticComponent<
  Rest & { checked?: boolean; defaultChecked?: boolean; onChange?: (on: boolean) => void; disabled?: boolean; tint?: GlassTintName; tune?: GlassTune; squish?: GlassSquish } & RefAttributes<HTMLButtonElement>
>;
export declare const SWITCH_METRICS: Record<string, number>;
export declare const GlassSlider: ForwardRefExoticComponent<
  Rest & {
    value?: number;
    defaultValue?: number;
    min?: number;
    max?: number;
    step?: number;
    onChange?: (v: number) => void;
    onChangeEnd?: (v: number) => void;
    disabled?: boolean;
    tint?: GlassTintName;
    thumb?: boolean;
    width?: number;
    tune?: GlassTune;
    squish?: GlassSquish;
  } & RefAttributes<HTMLDivElement>
>;
export declare const SLIDER_METRICS: Record<string, number>;
export declare const GlassStepper: ForwardRefExoticComponent<
  Rest & { value?: number; defaultValue?: number; min?: number; max?: number; step?: number; wrap?: boolean; onChange?: (v: number) => void; disabled?: boolean; tune?: GlassTune; squish?: GlassSquish } & RefAttributes<HTMLDivElement>
>;
export declare const STEPPER_METRICS: Record<string, number>;
export type GlassSegmentItem = string | { label?: string; icon?: Icon };
export declare const GlassSegmented: ForwardRefExoticComponent<
  Rest & { items?: GlassSegmentItem[]; value?: number; defaultValue?: number; onChange?: (i: number) => void; width?: number; disabled?: boolean; tune?: GlassTune; squish?: GlassSquish } & RefAttributes<HTMLDivElement>
>;
export declare const SEGMENTED_ICONS: Record<string, Icon>;
export type GlassButtonProps = Rest & {
  /** SwiftUI .buttonStyle (1.5: prominent). */
  buttonStyle?: 'glass' | 'glassProminent';
  /** SwiftUI .controlSize (1.5: size). */
  controlSize?: 'mini' | 'small' | 'regular' | 'large' | 'extraLarge';
  tint?: GlassTintName;
  action?: () => void;
  role?: 'cancel' | 'destructive';
  prominent?: boolean;
  size?: string;
  width?: number;
  height?: number;
  font?: string;
  fill?: string;
  color?: string;
  icon?: Icon;
  label?: ReactNode;
  disabled?: boolean;
  lens?: GlassLens;
  tune?: GlassTune;
  squish?: GlassSquish;
  children?: ReactNode;
};
export declare const GlassButton: ForwardRefExoticComponent<GlassButtonProps & RefAttributes<HTMLButtonElement>>;
export declare const BUTTON_SIZES: Record<string, Record<string, number>>;
export declare const GlassTextField: ForwardRefExoticComponent<
  Rest & {
    textFieldStyle?: 'automatic' | 'roundedBorder';
    variant?: 'glass' | 'rounded';
    value?: string;
    defaultValue?: string;
    onChange?: (text: string) => void;
    placeholder?: string;
    width?: number;
    autoFocus?: boolean;
    tune?: GlassTune;
    squish?: GlassSquish;
  } & RefAttributes<HTMLInputElement>
>;
export declare const GlassSearchField: ForwardRefExoticComponent<
  Rest & { value?: string; defaultValue?: string; onChange?: (text: string) => void; placeholder?: string; width?: number; icon?: Icon; autoFocus?: boolean; tune?: GlassTune; squish?: GlassSquish } & RefAttributes<HTMLInputElement>
>;
export interface GlassTab {
  label: string;
  icon?: Icon;
  badge?: number | string;
}
export declare const GlassTabBar: ForwardRefExoticComponent<
  Rest & { tabs?: GlassTab[]; value?: number; defaultValue?: number; onChange?: (i: number) => void; tint?: GlassTintName; accent?: string; fixed?: boolean; tune?: GlassTune } & RefAttributes<HTMLDivElement>
>;
export declare const TAB_BAR_LAYOUT: Record<string, number>;
export declare function GlassPageControl(props: Rest & { count?: number; value?: number; defaultValue?: number; onChange?: (i: number) => void; width?: number; tune?: GlassTune; squish?: GlassSquish }): ReactElement;
export declare function GlassScrollEdge(props: Rest & { height?: number; tune?: GlassTune }): ReactElement;
export declare function GlassIcon(props: { src: string; w?: number; h?: number; cx?: number; cy?: number; color?: string; style?: CSSProperties }): ReactElement;
export declare const GlassToolbarGroup: ForwardRefExoticComponent<Rest & { placement?: 'top' | 'bottom'; lens?: GlassLens; tune?: GlassTune; children?: ReactNode } & RefAttributes<HTMLDivElement>>;
export declare function GlassProgressBar(props: Rest & { value?: number; tint?: GlassTintName; color?: string; width?: number; tune?: GlassTune }): ReactElement;
export declare function GlassSpinner(props: Rest & { paused?: boolean; tune?: GlassTune }): ReactElement;
export declare function GlassGauge(props: Rest & { value?: number; label?: string; tune?: GlassTune }): ReactElement;
export declare function GlassMorph(props: Rest & { items?: { icon: Icon; onPress?: () => void }[]; open?: boolean; defaultOpen?: boolean; onToggle?: (open: boolean) => void; toggleIcons?: { open?: Icon; close?: Icon }; tune?: GlassTune }): ReactElement;
export declare function morphSpring(s: { x: number; v: number }, target: number, omega: number, zeta: number, dt: number): boolean;

// --- Dates --------------------------------------------------------------------------------
export interface GlassWheelColumn {
  [key: string]: unknown;
}
export declare const DATE_WHEEL_COLUMNS: GlassWheelColumn[];
export declare const TIME_WHEEL_COLUMNS: GlassWheelColumn[];
export declare function GlassWheelPicker(props: Rest & { columns?: GlassWheelColumn[]; onChange?: (values: unknown[]) => void; width?: number; tune?: GlassTune }): ReactElement;
export declare function GlassDateCompact(props: Rest & { date?: string; time?: string; dateWidth?: number; timeWidth?: number; onDate?: () => void; onTime?: () => void; tune?: GlassTune }): ReactElement;
export declare function GlassCalendar(
  props: Rest & { year?: number; month?: number; selected?: number; today?: number; onSelect?: (day: number) => void; onPrev?: () => void; onNext?: () => void; icons?: Record<string, Icon>; width?: number; tune?: GlassTune }
): ReactElement;

// --- Menus, popovers, sheets, alerts ---------------------------------------------------------
export type GlassMenuItem = { label: string; icon?: Icon; checked?: boolean; role?: 'destructive'; items?: GlassMenuItem[]; onSelect?: () => void; [key: string]: unknown } | 'separator';
/** Shared by everything that opens: SwiftUI's isPresented binding (controlled or not). */
export interface GlassPresented {
  isPresented?: boolean;
  defaultPresented?: boolean;
  onPresentedChange?: (open: boolean) => void;
  /** 1.5.3's name for onPresentedChange (GlassMenu, GlassPopover, GlassPicker). */
  onOpenChange?: (open: boolean) => void;
  onDismiss?: () => void;
}
export declare function GlassMenu(
  props: GlassPresented & { label?: ReactNode; icon?: Icon; children?: ReactNode; items?: GlassMenuItem[]; onSelect?: (item: GlassMenuItem) => void; anchor?: RefObject<HTMLElement | null>; width?: number; height?: number; checkIcon?: Icon; chevronIcon?: Icon; tune?: GlassTune; triggerTune?: GlassTune; variant?: 'menu' | 'context' | 'picker' }
): ReactElement;
export declare function GlassPicker<T = unknown>(
  props: GlassPresented & {
    label?: ReactNode;
    selection?: T;
    defaultSelection?: T;
    onSelectionChange?: (v: T) => void;
    onChange?: (v: T) => void;
    children?: ReactNode;
    options?: { value: T; label?: string }[];
    buttonStyle?: 'plain' | 'glass' | 'glassProminent';
    tint?: GlassTintName;
    trigger?: ReactNode;
    anchor?: RefObject<HTMLElement | null>;
    width?: number;
    height?: number;
    checkIcon?: Icon;
    tune?: GlassTune;
  }
): ReactElement;
export declare function GlassPopover(
  props: GlassPresented & { children?: ReactNode; content?: ReactNode; label?: ReactNode; icon?: Icon; width?: number; height?: number; tail?: Record<string, number> | false; tune?: GlassTune; anchor?: RefObject<HTMLElement | null>; triggerTune?: GlassTune }
): ReactElement;
export declare function GlassSheet(
  props: GlassPresented & {
    children?: ReactNode;
    /** 1.5 names */
    open?: boolean;
    onClose?: () => void;
    presentationDetents?: ('medium' | 'large')[];
    detents?: ('medium' | 'large')[];
    detent?: 'medium' | 'large';
    onDetentChange?: (d: 'medium' | 'large') => void;
    tune?: GlassTune;
    height?: number;
  }
): ReactElement | null;
export type GlassAction = { label: string; role?: 'cancel' | 'destructive'; action?: () => void; [key: string]: unknown };
export declare function GlassAlert(props: GlassPresented & Rest & { title?: ReactNode; message?: ReactNode; children?: ReactNode; actions?: GlassAction[]; tune?: GlassTune }): ReactElement;
export declare function GlassConfirmationDialog(
  props: GlassPresented & { children?: ReactNode; title?: ReactNode; message?: ReactNode; actions?: GlassAction[]; anchor?: RefObject<HTMLElement | null>; tail?: Record<string, number> | false; tune?: GlassTune }
): ReactElement;
export declare function GlassContextMenu(props: GlassPresented & { children?: ReactNode; menuItems?: GlassMenuItem[]; items?: GlassMenuItem[]; onSelect?: (item: GlassMenuItem) => void; width?: number; height?: number; tune?: GlassTune }): ReactElement;
export declare function GlassDivider(): ReactElement;
export declare function GlassSection(props?: { children?: ReactNode; [key: string]: unknown }): ReactElement;
export declare function GlassSafeArea(props?: Record<string, unknown>): ReactElement;
// The panels alone (placed by you).
export declare const GlassMenuPanel: ForwardRefExoticComponent<
  Rest & { items?: GlassMenuItem[]; variant?: 'menu' | 'context' | 'picker'; width?: number; height?: number; onSelect?: (item: GlassMenuItem) => void; checkIcon?: Icon; chevronIcon?: Icon; tune?: GlassTune } & RefAttributes<HTMLDivElement>
>;
export declare const GlassPopoverPanel: ForwardRefExoticComponent<Rest & { width?: number; height?: number; tail?: Record<string, number> | false; tune?: GlassTune; children?: ReactNode } & RefAttributes<HTMLDivElement>>;
export declare const GlassSheetPanel: ForwardRefExoticComponent<
  Rest & { presentationDetents?: ('medium' | 'large')[]; detent?: 'medium' | 'large'; height?: number; onGrab?: (e: PointerEvent) => void; moving?: boolean; tune?: GlassTune; children?: ReactNode } & RefAttributes<HTMLDivElement>
>;
export declare const GlassAlertPanel: ForwardRefExoticComponent<Rest & { title?: ReactNode; message?: ReactNode; actions?: GlassAction[]; variant?: 'alert' | 'dialog'; tail?: Record<string, number> | false; tune?: GlassTune } & RefAttributes<HTMLDivElement>>;
// Plain JavaScript (and 1.5's call shapes).
export interface GlassPresentedController {
  open(): void;
  close(): void;
  toggle(): void;
  destroy(): void;
  readonly isOpen: boolean;
  [key: string]: unknown;
}
export declare function createMenu(anchor: HTMLElement, second?: unknown, third?: unknown): GlassPresentedController;
export declare function createSelect(anchor: HTMLElement, second?: unknown, third?: unknown): GlassPresentedController;
export declare function createPopover(anchor: HTMLElement, second?: unknown, third?: unknown): GlassPresentedController;
export declare function createSheet(first?: unknown, second?: unknown): GlassPresentedController;
export declare function createAlert(options?: Record<string, unknown>): GlassPresentedController;
export declare function createConfirmationDialog(anchor: HTMLElement, options?: Record<string, unknown>): GlassPresentedController;

// --- Materials (the lenses the controls use; for building your own) ---------------------------
export declare const GRADES: Record<string, unknown>;
export declare function buttonLens(...args: unknown[]): GlassLens;
export declare function toolbarLens(...args: unknown[]): GlassLens;
export declare function toolbarBottomLens(...args: unknown[]): GlassLens;
export declare function scrollEdgeLens(...args: unknown[]): GlassLens;
export declare function menuButtonTweak(...args: unknown[]): GlassLens;
export declare function withTweak(...args: unknown[]): GlassLens;
export declare function textFieldLens(...args: unknown[]): GlassLens;
export declare function searchFieldLens(...args: unknown[]): GlassLens;
export declare function menuPanelLens(...args: unknown[]): GlassLens;
export declare function contextMenuLens(...args: unknown[]): GlassLens;
export declare function popoverLens(...args: unknown[]): GlassLens;
export declare const POPOVER_TAIL: Record<string, number>;
export declare function pickerButtonTweak(...args: unknown[]): GlassLens;
export declare function pickerPanelLens(...args: unknown[]): GlassLens;
export declare function sheetLens(...args: unknown[]): GlassLens;
export declare function alertLens(...args: unknown[]): GlassLens;
export declare function dialogLens(...args: unknown[]): GlassLens;
export declare const DIALOG_TAIL: Record<string, number>;

// --- Glassparency 1.5's API on the 2.0 engine ---------------------------------------------------
import type * as G15 from '../npm/index';
export type {
  GlassColor,
  GlassTint,
  GlassLayer,
  GlassGroupName,
  GlassProps,
  GlassCustomShape,
  GlassToast,
  GlassToaster,
  GlassSquish as GlassSquishController,
  GlassShape,
  GlassShapeSpring,
  GlassShapeSpringOptions,
  GlassMorphOptions,
  GlassMorph as GlassMorphFilm,
  GlassHandle,
  GlassGroupController,
} from '../npm/index';
// 1.5 controls with no Apple twin
export declare const GlassCheckbox: typeof G15.GlassCheckbox;
export declare const GlassRadio: typeof G15.GlassRadio;
export declare const GlassSidebar: typeof G15.GlassSidebar;
export declare const GlassRangeSlider: typeof G15.GlassRangeSlider;
export declare const GlassBlockSlider: typeof G15.GlassBlockSlider;
export declare const GlassTooltip: typeof G15.GlassTooltip;
export declare const useGlassToaster: typeof G15.useGlassToaster;
export declare const GlassProgress: typeof G15.GlassProgress;
export declare const GlassSelect: typeof G15.GlassSelect;
// 1.5's own versions of the controls 2.0 rebuilt
export declare const GlassSwitch15: typeof G15.GlassSwitch;
export declare const GlassSlider15: typeof G15.GlassSlider;
export declare const GlassTextField15: typeof G15.GlassTextField;
export declare const GlassTabBar15: typeof G15.GlassTabBar;
export declare const GlassSegmented15: typeof G15.GlassSegmented;
export declare const GlassStepper15: typeof G15.GlassStepper;
export declare const GlassPopover15: typeof G15.GlassPopover;
export declare const GlassMenu15: typeof G15.GlassMenu;
export declare const GlassSheet15: typeof G15.GlassSheet;
export declare const GlassScrollEdge15: typeof G15.GlassScrollEdge;
export declare const Glass15: typeof G15.Glass;
export declare const useGlass15: typeof G15.useGlass;
// groups, text, props, motion
export declare const GlassGroup: typeof G15.GlassGroup;
export declare const GlassText15: typeof G15.GlassText;
export declare const createGlassGroup: typeof G15.createGlassGroup;
export declare const attachGlass: typeof G15.attachGlass;
export declare const setGlassProps: typeof G15.setGlassProps;
export declare const getGlassProps: typeof G15.getGlassProps;
export declare const mergeGlassProps: typeof G15.mergeGlassProps;
export declare const createShapeSpring: typeof G15.createShapeSpring;
export declare const glassMorph: typeof G15.glassMorph;
export declare const useShapeSpring: typeof G15.useShapeSpring;
export declare const useGlassMorph: typeof G15.useGlassMorph;
export declare const defineGlassElement: typeof G15.defineGlassElement;
export declare const GLASS_ELEMENT: typeof G15.GLASS_ELEMENT;
// plain-JavaScript controls
export declare const createSwitch: typeof G15.createSwitch;
export declare const createSlider: typeof G15.createSlider;
export declare const createCheckbox: typeof G15.createCheckbox;
export declare const createRadio: typeof G15.createRadio;
export declare const createTextField: typeof G15.createTextField;
export declare const createLensBar: typeof G15.createLensBar;
export declare const createTabBar: typeof G15.createTabBar;
export declare const createSidebar: typeof G15.createSidebar;
export declare const createProgress: typeof G15.createProgress;
export declare const createSegmented: typeof G15.createSegmented;
export declare const createStepper: typeof G15.createStepper;
export declare const createRangeSlider: typeof G15.createRangeSlider;
export declare const createBlockSlider: typeof G15.createBlockSlider;
export declare const createTooltip: typeof G15.createTooltip;
export declare const createToaster: typeof G15.createToaster;
export declare const getGlassOverlay: typeof G15.getGlassOverlay;
export declare const createSquish: typeof G15.createSquish;
export declare const stretchFor: typeof G15.stretchFor;
export declare const reserveSnapshotArea: typeof G15.reserveSnapshotArea;
export declare const createScrollEdge: typeof G15.createScrollEdge;
// status, quality, power, light, layers
export declare const enableTiltHighlight: typeof G15.enableTiltHighlight;
export declare const requestGlassRender: typeof G15.requestGlassRender;
export declare const getGlassStatus: typeof G15.getGlassStatus;
export declare const subscribeGlassStatus: typeof G15.subscribeGlassStatus;
export declare const getGlassQuality: typeof G15.getGlassQuality;
export declare const subscribeGlassQuality: typeof G15.subscribeGlassQuality;
export declare const GLASS_QUALITY_LEVELS: typeof G15.GLASS_QUALITY_LEVELS;
export declare const getGlassPower: typeof G15.getGlassPower;
export declare const subscribeGlassPower: typeof G15.subscribeGlassPower;
/** Always false on 2.0 (no live SVG glass). */
export declare const GLASS_LIVE_SUPPORTED: false;
/** Always false on 2.0 (the engine draws from its own page picture). */
export declare const GLASS_CANVAS_BACKDROP_SUPPORTED: false;
export declare const GLASS_LAYERS: typeof G15.GLASS_LAYERS;
export declare const getGlassGlobal: typeof G15.getGlassGlobal;
export declare const getGlassTheme: typeof G15.getGlassTheme;
export declare const GLASS_VERSION: string;
/** 2.0: renders its element and children; glass needs no layer host. */
export declare const GlassLayerHost: ForwardRefExoticComponent<Rest & { as?: string; layer?: G15.GlassLayer; children?: ReactNode } & RefAttributes<HTMLElement>>;
// 1.5 devtools names (also in 1.5's main entry)
export declare const setGlassOverride: typeof G15.setGlassOverride;
export declare const clearGlassOverride: typeof G15.clearGlassOverride;
export declare const getGlassOverride: typeof G15.getGlassOverride;
export declare const setGlassStateOverride: typeof G15.setGlassStateOverride;
export declare const setGlassForcedState: typeof G15.setGlassForcedState;
export declare const rawGlassGroup: typeof G15.rawGlassGroup;
export declare const rawGlassThemeGroup: typeof G15.rawGlassThemeGroup;
export declare const rawGlassDefaults: typeof G15.rawGlassDefaults;
export declare const glassGroupNames: typeof G15.glassGroupNames;
export declare const isGlassColor: typeof G15.isGlassColor;
export declare const glassLiveCount: typeof G15.glassLiveCount;
export declare const glassStats: typeof G15.glassStats;
export declare function getGlassInfo(el: Element | null | undefined): { group: string; renderer: 'webgl' | 'css'; props: Record<string, unknown> } | null;
/** No effect on 2.0 (resolves 0). */
export declare function loseGlassContext(options?: { restoreAfter?: number | null }): Promise<number>;
/** The 2.0 engine lens a resolved 1.5 group maps to (for tuning). */
export declare function legacyLensOf(resolved: Record<string, unknown>, el?: Element): GlassLens;
