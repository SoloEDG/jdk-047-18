export const DEFAULT_MAX_GLIDE = 6;
export const MAX_LINES = 32;
export const MAX_PINS = 4;
// 断音代价（格）：继续跟随的移动距离超过它时，联合分配宁可断音重新起音。
export const BREAK_COST = 2.5;
// 普通声线的硬跟随上限（格）：即使联合分配划算，也不把声线续到更远的群体。
export const HARD_JUMP = 4;
// 钉住声线的硬跟随上限（格），滑音上限对钉住声线同样生效。
export const PIN_JUMP = 8;
