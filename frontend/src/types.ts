export type BusinessType = 'cafe' | 'retail_shop' | 'salon_service' | 'fitness_studio' | 'other'

export interface Inputs {
  monthly_rent: number
  hourly_wage: number
  shift_hours: number
  capacity_per_worker: number
  avg_price: number
  unit_cost: number
  baseline_daily_demand: number
  baseline_price: number
  price_elasticity: number
  daily_ad_spend: number
  ad_sensitivity: number
}

export interface Template { business_type: BusinessType; name: string; unit: string; inputs: Inputs }

export interface CurvePoint { price: number; demand: number; workers: number; revenue: number; total_cost: number; net_profit: number }
export interface LaborCliff { price: number; workers_below: number; workers_above: number; profit_jump: number }
export type Warning = 'price_below_unit_cost' | 'break_even_above_team_capacity' | 'optimal_price_at_search_limit' | 'demand_projection_capped'

/** One plan's numbers, without the chart data. */
export interface Metrics {
  daily_fixed_cost: number
  demand: number
  workers_needed: number
  worker_utilization: number
  daily_labor_cost: number
  daily_variable_cost: number
  total_daily_cost: number
  daily_revenue: number
  gross_margin_pct: number
  net_daily_profit: number
  monthly_net_profit: number
  break_even_units: number | null
  optimal_price: number
  optimal_daily_profit: number
  drift_gap: number
  hiring_cliff_warning: boolean
  strain_warning: boolean
  next_test: { price: number; net_daily_profit: number; daily_gain: number }
  warnings: Warning[]
}
export interface Simulation extends Metrics { labor_cliffs: LaborCliff[]; curve_points: CurvePoint[] }

export interface Delta {
  monthly_profit_delta: number
  daily_volume_delta: number
  workers_delta: number
  break_even_delta: number | null
  gross_margin_delta: number
  drift_gap_delta: number
}
export interface Comparison { plan_a: Metrics; plan_b: Metrics; delta: Delta }

export type SpecialistId = 'finance_bot' | 'analyst_bot' | 'marketing_bot' | 'ops_bot' | 'risk_bot' | 'supply_chain_bot' | 'cx_bot'
export type BotId = SpecialistId | 'cfo_bot'
export interface Bot { bot_id: BotId; name: string; role: string; color: string; icon: string; focus: string }

export interface QuickAction { label: string; suggested_inputs: Partial<Inputs> }
export type ReplySource = 'supplied' | 'evidence' | 'clarify' | 'purchases' | 'reported' | 'guidance' | "device-model" | "server-model" | "ai-wording" | "server-unknown"
export interface ChatReply { bot_id: BotId; role: string; reply: string; quick_actions: QuickAction[]; source?: ReplySource; wording?: string; providerName?: string }

export type Status = 'good' | 'watch' | 'alert'
export type Verdict = 'approve' | 'revise' | 'caution'
export type RiskCategory =
  | 'labor_cliff' | 'elasticity_loss' | 'margin_squeeze' | 'ad_diminishing_returns' | 'cash_flow_risk' | 'supplier_cost_risk' | 'service_strain'
export interface Opinion { bot_id: SpecialistId; role: string; status: Status; take: string }
export interface Memo {
  memo_title: string
  verdict: Verdict
  executive_summary: string
  bot_opinions: Opinion[]
  top_hidden_risk: { category: RiskCategory; detail: string }
  estimated_monthly_upside: number
  action_steps: string[]
}

export type PlanKey = 'A' | 'B'
export interface Plans { A: Inputs; B: Inputs }

/** The server saves only these, and reads them from here (server/saved/handler.js). */
export const CALENDAR_CATEGORIES = ['revenue', 'payroll', 'rent', 'supplier', 'marketing', 'decision'] as const
export const CALENDAR_SOURCES = ['manual', 'simulator', 'brief'] as const
export type CalendarCategory = (typeof CALENDAR_CATEGORIES)[number]
export interface CalendarEvent {
  id: string
  date: string // YYYY-MM-DD
  title: string
  category: CalendarCategory
  /** Positive for cash inflows, negative for outflows, 0 for planning milestones. */
  amount: number
  notes?: string
  source?: (typeof CALENDAR_SOURCES)[number]
  syncState?: 'device' | 'confirmed' | 'unconfirmed'
  /** Changed here before the account confirmed having it. */
  edited?: boolean
  /** A deletion got no clear answer, so the account may not have it any more. Nothing was typed: the account decides. */
  unsure?: boolean
  /** When it was last typed in this browser. Two tabs compare this to agree on the newest words. */
  at?: number
  /** The id it had in the browser that added it, before the account gave it one. */
  client_id?: string
}
export type CalendarEventInput = Pick<CalendarEvent, 'date' | 'title' | 'category' | 'amount' | 'notes' | 'source'>

export type AppView = 'landing' | 'simulator' | 'calendar' | 'questions' | 'how-it-works' | 'signin' | 'intelligence' | 'dashboard' | 'skills' | 'connections' | 'plans'
