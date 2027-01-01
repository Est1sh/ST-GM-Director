/**
 * Story calendar / clock timestamp extractor and elapsed-span detector.
 * Zero-API deterministic parsing with:
 * - Multi-format normalization (full-width chars, Chinese numerals incl. 廿/卅/百/千,
 *   flexible separators incl. `年-`/`月-`/`日-`/`·`, weekdays, English months, AM/PM,
 *   `HH点MM分`, shichen+刻, custom fictional month names, Day X / D12, Unix epochs)
 * - Path-weighted MVU extraction with noise-subtree/key rejection, placeholder guards,
 *   split sibling-key merging (e.g. `年历` + `时间`), and cross-turn same-path pairing
 * - Consistent Gregorian vs. fantasy-360 calendar arithmetic and safe 3-tier degradation
 */

const CN_DIGIT_MAP = Object.freeze({
    零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
});

const CN_UNIT_MAP = Object.freeze({
    十: 10, 廿: 20, 卅: 30, 卌: 40, 百: 100, 千: 1000, 万: 10000,
});

const EN_MONTH_MAP = Object.freeze({
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
});

const SHICHEN_HOUR = Object.freeze({
    子: 23, 丑: 1, 寅: 3, 卯: 5, 辰: 7, 巳: 9, 午: 11, 未: 13, 申: 15, 酉: 17, 戌: 19, 亥: 21,
});

const PERIOD_OF_DAY_HOUR = Object.freeze({
    凌晨: 3, 拂晓: 5, 黎明: 5, 清晨: 6, 早晨: 7, 早上: 8, 上午: 10,
    正午: 12, 中午: 12, 午后: 14, 下午: 15, 傍晚: 18, 黄昏: 18,
    入夜: 20, 晚上: 20, 夜里: 21, 深夜: 23, 午夜: 0,
});

const PLACEHOLDER_TIME_RE = /(?:未知时间|未知日期|等待\s*ai|待\s*ai|待生成|未设定|暂未设定|暂无时间|尚未设定|暂定|\bunknown\b|\btbd\b|\btba\b|\bn\/a\b|yyyy|mm-dd|dd\/mm)/i;
const ERA_PREFIX_RE = /((?:第\s*[一二三四五六七八九十百千万\d]+\s*纪元|[一二三四五六七八九十百\d]*元会历|[\u4e00-\u9fa5]{2,8}(?:纪元|历|年号)|公元前|公元|\b(?:BCE|BC|CE|AD)\b))\s*[·•\-—/:：]?\s*(?=(?:\d{1,5}|[零〇一二两三四五六七八九十百千万]{1,7})\s*(?:年|[-/.·•]))/i;
const WEEKDAY_TOKEN_RE = /(^|[\s\-_/·•,，|;；()（）])((?:[（(]\s*)?(?:星期[一二三四五六日天]|礼拜[一二三四五六日天]|周[一二三四五六日天]|\b(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)(?:day)?\.?\b)(?:\s*[）)])?)(?=$|[\s\-_/·•,，|;；()（）])/gi;

const NUMERIC_YMD_RE = /(?:^|[^\dA-Za-z])(?:第\s*)?(\d{1,5})\s*(?:年[\s\-_/·•,，、]*|[-/.·•]\s*)(\d{1,2})\s*(?:月[\s\-_/·•,，、]*|[-/.·•]\s*)(\d{1,2})\s*(?:日|号)?(?=$|[^\dA-Za-z]|T\d{1,2}:)/i;
const CN_YMD_RE = /(?:^|[^\d])(?:第\s*)?(\d{1,5}|[零〇一二两三四五六七八九十百千万]{1,7})\s*年[\s\-_/·•,，、]*(?:第?\s*)?(\d{1,2}|[一二三四五六七八九十冬腊正元]{1,3})\s*月[\s\-_/·•,，、]*(?:初\s*)?(\d{1,2}|[一二三四五六七八九十廿卅]{1,3})\s*(?:日|号)?/;
const CUSTOM_MONTH_YMD_RE = /(?:^|[^\d])(\d{1,5}|[零〇一二两三四五六七八九十百千万]{1,7})\s*年[\s\-_/·•,，、]*([\u4e00-\u9fa5A-Za-z]{1,8}月)[\s\-_/·•,，、]*(?:初\s*)?(\d{1,2}|[一二三四五六七八九十廿卅]{1,3})\s*(?:日|号)?/;
const EN_MDY_RE = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,5})\b/i;
const EN_DMY_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?,?\s+(\d{2,5})\b/i;
const NUMERIC_MDY_DMY_RE = /(?:^|[^\d])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?!\d)/;
const DAY_INDEX_GLOBAL_RE = /(?:第\s*(\d{1,4}|[一二三四五六七八九十两百千万]{1,6})\s*(?:天|日)|\bDay\s*(\d{1,4})\b)/gi;

const CLOCK_12H_RE = /(?:^|[^\d])(上午|早上|早晨|清晨|凌晨|午夜|正午|中午|下午|午后|傍晚|晚上|夜里|深夜|入夜)?\s*(\d{1,2})\s*(?:(?::\s*([0-5]\d)(?::[0-5]\d)?(?!\d)|(?:时|点)(?:(\d{1,2})\s*分(?!钟)|([0-5]\d)(?!\s*[\d分个碗件名位只条本张台辆间栋层米秒天日年月岁块元次步下拳脚倍人瓶封杯箱袋])(?=[^\d]|$)|(半)|([一二三四1234])\s*刻|整)?)(?:\s*(AM|PM|a\.m\.|p\.m\.))?|\s+(AM|PM|a\.m\.|p\.m\.))(?![A-Za-z])/i;
const CLOCK_24H_RE = /(?:^|[^\d])([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?::([0-5]\d))?(?!\d)/;
const CN_CLOCK_RE = /(?:^|[^\d])(上午|早上|早晨|清晨|凌晨|午夜|正午|中午|下午|午后|傍晚|晚上|夜里|深夜|入夜)?\s*(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})\s*(?:时|点)(?:(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})\s*分(?!钟)|([0-5]\d)(?!\s*[\d分个碗件名位只条本张台辆间栋层米秒天日年月岁块元次步下拳脚倍人瓶封杯箱袋])(?=$|[\s,，。；、·•|)\]])|(半)|([一二三四1234])\s*刻|(整)|(?=$|[\s,，。；、·•|)\]]))(?![钟儿子都就也头东西意法建理])/;
const SHICHEN_RE = /([子丑寅卯辰巳午未申酉戌亥])时(?:([一二三四1234])\s*刻|(初|正|末))?/;
const PERIOD_OF_DAY_RE = /(凌晨|拂晓|黎明|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|晚上|夜里|深夜|午夜)/;

const NON_CUSTOM_MONTH_RE = /^(?:这个|那个|上个|下个|本|上|下|次|隔|半|数|几|每|整|单|双|全|今|明|昨|多|一|二|三|四|五|六|七|八|九|十|冬|腊|正|元)+月$/;

const MVU_NOISE_CONTAINER_RE = /(?:未完成|已完成|任务|委托|日志|记录|历史|回忆|记忆|事件|动向|新闻|消息|传闻|备注|档案|备忘|日程|计划|邮件|聊天|附近的人|队友|敌人|npcs?|items?|inventory|todo|task|quest|log|history|record|memory|event|news|message|note|memo|archive|cache|mail|chat|plan|schedule|companions?|roster)/i;
const MVU_NOISE_KEY_RE = /(?:起始|开始|创建|生成|更新|修改|截止|结束|过期|失效|出生|入队|上次|前次|旧|历史|预计|计划|目标|倒计时|冷却|持续|耗时|start|begin|create|created|update|updated|modify|modified|deadline|due|end|finish|expire|expired|birth|born|last|prev|previous|old|eta|countdown|cooldown|duration|elapsed)/i;
const MVU_PREFERRED_CONTAINER_RE = /^(?:世界|世界信息|世界状态|当前|当前状态|全局|环境|场景|历法|时间|日期|状态|系统|world|world_?info|current|env|environment|global|scene|calendar|clock|time|date|status|state)$/i;

const MVU_TIME_KEY_RE = /^(?:时间|当前时间|世界时间|游戏时间|故事时间|此刻时间|现在时间|日期时间|年历|日期|当前日期|世界日期|天数|第几天|历法|历日|纪年|时刻|当前时刻|时辰|时段|时间段|date|time|datetime|timestamp|unix|epoch|current_?time|cur_?time|world_?time|game_?time|story_?time|in_game_?time|current_?date|cur_?date|world_?date|day|days|clock|calendar)$/i;
const MVU_UNIX_KEY_RE = /^(?:timestamp|unix|epoch|unix_?time|epoch_?ms)$/i;
const MVU_ERA_KEY_RE = /^(?:纪元|年号|历法名|历名|era|calendar_?name)$/i;
const MVU_YEAR_KEY_RE = /^(?:年|年份|year)$/i;
const MVU_MONTH_KEY_RE = /^(?:月|月份|month)$/i;
const MVU_DAY_KEY_RE = /^(?:日|号|天数|day|days)$/i;
const MVU_HOUR_KEY_RE = /^(?:时|小时|hour|hours)$/i;
const MVU_MINUTE_KEY_RE = /^(?:分|分钟|minute|minutes)$/i;
const MVU_PERIOD_KEY_RE = /^(?:时段|时间段|时辰|早晚|昼夜|period|time_?of_?day|shichen)$/i;

const IMMEDIATE_CONTINUATION_RE = /(?:紧接着|话音未落|话音刚落|就在此时|几乎同时|下一瞬|下一秒|转瞬|刹那间|眼皮未抬|还没等.{0,8}(?:说完|落地|回过神)|同一刻|当即|立刻|马上|顺势|接着刚才|片刻之后|没过一会儿|没过多久|几秒后|十几秒后|眨眼间)/;
const SHORT_MIN_RE = /(?:(?:过了|约莫|短短|大约|熬过|等了|耗时|足足)\s*(\d{1,2}|[一二三四五半两十]{1,3})\s*(?:分钟|分多钟|刻钟|盏茶)|(\d{1,2}|[一二三四五半两十]{1,3})\s*(?:分钟|分多钟|刻钟|盏茶)(?:后|之后|过去|已过))/;
const HOUR_RE = /(?:(?:过了|约莫|大约|熬过|等了|耗时|足足)\s*(\d{1,2}|[一二三四五六七八九十两半]{1,3})\s*(?:个)?(?:小时|时辰)|(\d{1,2}|[一二三四五六七八九十两半]{1,3})\s*(?:个)?(?:小时|时辰)(?:后|之后|过去|已过))/;
const DAY_SPAN_RE = /(?:(?:过了|约莫|大约)\s*(\d{1,3}|[一二三四五六七八九十两百]{1,5})\s*(?:天|日)|(\d{1,3}|[一二三四五六七八九十两百]{1,5})\s*(?:天|日)(?:之后|过去)|(?:^|[\n。；！？])\s*(\d{1,3}|[一二三四五六七八九十两百]{1,5})\s*(?:天|日)后(?=[，。；！？、\n\s]|$))/;
const DAY_SPAN_NEXT_RE = /(?:第二天|次日|翌日|隔天|隔日|次晨)/g;
const MULTI_DAY_JUMP_RE = /(?:(?:过了|约莫|大约|转眼|一晃)?\s*(?:数日|几天|三两天|两三天|三五天|一周|一星期|半月|半个月|一月|一个月|数周|数月|(?:\d{1,3}|[一二三四五六七八九十两百]{1,5})\s*(?:天|日|周|个月))\s*(?:后|之后|过去))/;
const MULTI_DAY_NEXT_RE = /(?:第二天|次日|翌日|隔天|隔日|次晨|下周|次周|隔月)/g;

function hasUnprefixedToken(text, globalRe, excludedPrevChars) {
    const s = String(text || '');
    const re = new RegExp(globalRe.source, globalRe.flags);
    let m;
    while ((m = re.exec(s)) !== null) {
        const prev = m.index > 0 ? s[m.index - 1] : '';
        if (!excludedPrevChars.includes(prev)) return true;
        if (m[0].length === 0) re.lastIndex++;
    }
    return false;
}

function matchDayIndex(text) {
    const s = String(text || '');
    const re = new RegExp(DAY_INDEX_GLOBAL_RE.source, DAY_INDEX_GLOBAL_RE.flags);
    let m;
    while ((m = re.exec(s)) !== null) {
        if (m[1] && m.index > 0 && s[m.index - 1] === '的') continue;
        return m;
    }
    return null;
}
const RETROSPECTIVE_DAY_RE = /(?:(?:这是|那是|已是|算起来是|已经是)[^，。；！？\n]{0,16}|(?:来到|来|抵达|进入|住在|待在|留在|离开|初到|初入)[^，。；！？\n]{0,10})的(?:第二天|次日|翌日)/g;
const ANNOTATED_MONTH_RE = /((?:(?!年)[\u4e00-\u9fa5A-Za-z]){1,12}月)\s*\(\s*(\d{1,2})\s*月?\s*\)/;
const ANNOTATED_MONTH_GLOBAL_RE = /((?:(?!年)[\u4e00-\u9fa5A-Za-z]){1,12}月)\s*\(\s*(\d{1,2})\s*月?\s*\)/g;

function stripRetrospectiveDayClauses(text) {
    return String(text || '').replace(RETROSPECTIVE_DAY_RE, '');
}

function toGregorianYear(y, era = '') {
    return era === 'BC' ? 1 - y : y;
}

function normalizeTimeText(raw) {
    return String(raw || '')
        .replace(/\u3000/g, ' ')
        .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .trim();
}

function isPlaceholderTimeText(s) {
    if (!s) return true;
    if (/^(?:未知|待定|暂无|无|空|null|undefined|none)$/i.test(s.trim())) return true;
    if (PLACEHOLDER_TIME_RE.test(s)) return true;
    return /^[\s\-_/·•—?？*~.:：]+$/.test(s);
}

function parseCnOrInt(raw) {
    const s = normalizeTimeText(raw).replace(/^初\s*/, '');
    if (!s) return NaN;
    if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
    if (s === '半') return 0.5;
    if (s === '刻' || s === '一刻') return 15;
    if (s in CN_DIGIT_MAP) return CN_DIGIT_MAP[s];

    // Pure positional Chinese digits (e.g. 二〇二六 / 四八八)
    if (/^[零〇一二两三四五六七八九]+$/.test(s)) {
        let out = 0;
        for (const ch of s) out = out * 10 + CN_DIGIT_MAP[ch];
        return out;
    }

    // Standard Chinese numeral with units (十/廿/卅/卌/百/千/万)
    if (!/^[零〇一二两三四五六七八九十廿卅卌百千万]+$/.test(s)) return NaN;
    let total = 0;
    let section = 0;
    let num = 0;
    for (const ch of s) {
        if (ch in CN_DIGIT_MAP) {
            num = CN_DIGIT_MAP[ch];
            continue;
        }
        const unit = CN_UNIT_MAP[ch];
        if (!unit) return NaN;
        if (unit === 20 || unit === 30 || unit === 40) {
            section += unit;
            num = 0;
        } else if (unit === 10000) {
            section = (section + num) * unit;
            total += section;
            section = 0;
            num = 0;
        } else {
            const factor = num === 0 ? 1 : num;
            section += factor * unit;
            num = 0;
        }
    }
    return total + section + num;
}

function parseMonthToken(raw) {
    const s = normalizeTimeText(raw).replace(/月$/, '');
    if (!s) return NaN;
    if (s === '正' || s === '元') return 1;
    if (s === '冬' || s === '仲冬') return 11;
    if (s === '腊') return 12;
    const lower = s.replace(/\.$/, '').toLowerCase();
    if (lower in EN_MONTH_MAP) return EN_MONTH_MAP[lower];
    return parseCnOrInt(s);
}

function normalizeEraToken(rawEra) {
    const s = normalizeTimeText(rawEra).replace(/[·•\-—/:：\s]+$/g, '');
    if (!s) return '';
    const upper = s.toUpperCase();
    if (upper === 'AD' || upper === 'CE' || s === '公元') return '';
    if (upper === 'BC' || upper === 'BCE' || s === '公元前') return 'BC';
    return s;
}

function extractEra(s) {
    const m = s.match(ERA_PREFIX_RE);
    return m ? normalizeEraToken(m[1]) : '';
}

function stripWeekdays(s) {
    let cur = String(s || '');
    for (let i = 0; i < 6; i++) {
        const next = cur.replace(WEEKDAY_TOKEN_RE, '$1 ');
        if (next === cur) break;
        cur = next;
    }
    return cur;
}

function isValidGregorian(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(2000, m - 1, d));
    dt.setUTCFullYear(y, m - 1, d);
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function computeGregorianMinutes(y, m, d, hh, mm) {
    const dt = new Date(Date.UTC(2000, m - 1, d, hh, mm));
    dt.setUTCFullYear(y, m - 1, d);
    return Math.floor(dt.getTime() / 60000);
}

function computeFantasy360Minutes(y, m, d, hh, mm, { monthsPerYear = 12, daysPerMonth = 30 } = {}) {
    return (((y * monthsPerYear) + (m - 1)) * daysPerMonth + (d - 1)) * 1440 + hh * 60 + mm;
}

function buildCalendarResult({ year, month, day, customMonth = '', customMonthAlias = '', era = '', sub }) {
    const hh = sub?.hh ?? 12;
    const mm = sub?.mm ?? 0;
    const dayOffset = Number(sub?.dayOffset) || 0;
    const hasClock = Boolean(sub?.hasClock);
    const isPeriodOnly = Boolean(sub?.isPeriodOnly);
    const timePart = hasClock ? ` ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : '';

    if (customMonth) {
        const eraTag = era ? `${era}·` : '';
        return {
            kind: 'calendar',
            key: `${eraTag}${year}-${customMonth}-${String(day).padStart(2, '0')}${timePart}`,
            epochMinutes: null,
            label: `${eraTag}${year}年${customMonth}${day}日${timePart}`,
            year,
            month: null,
            customMonth,
            customMonthAlias: customMonth,
            day,
            hour: hh,
            minute: mm,
            dayOffset,
            hasClock,
            isPeriodOnly,
            era,
            calendarSystem: 'custom_month',
        };
    }

    const gregY = toGregorianYear(year, era);
    const calendarSystem = isValidGregorian(gregY, month, day) ? 'gregorian' : 'fantasy360';
    const epochMinutes = (calendarSystem === 'gregorian'
        ? computeGregorianMinutes(gregY, month, day, hh, mm)
        : computeFantasy360Minutes(year, month, day, hh, mm, {
            monthsPerYear: Math.max(12, month),
            daysPerMonth: Math.max(30, day),
        })) + dayOffset * 1440;
    const eraTag = era ? `${era}·` : '';
    return {
        kind: 'calendar',
        key: `${eraTag}${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}${timePart}`,
        epochMinutes,
        label: `${eraTag}${year}年${month}月${day}日${timePart}`,
        year,
        month,
        customMonth: '',
        customMonthAlias,
        day,
        hour: hh,
        minute: mm,
        dayOffset,
        hasClock,
        isPeriodOnly,
        era,
        calendarSystem,
    };
}

function applyMeridiem(hh, meridiemRaw) {
    const mer = normalizeTimeText(meridiemRaw).toUpperCase().replace(/\./g, '');
    if (!mer) return hh;
    if (mer === '晚上' || mer === '夜里' || mer === '深夜' || mer === '入夜') {
        if (hh === 12) return 0;
        if (hh >= 1 && hh <= 11) return hh + 12;
        return hh;
    }
    if (mer === '正午' || mer === '中午') {
        if (hh >= 1 && hh <= 5) return hh + 12;
        return hh;
    }
    if (mer === 'PM' || mer === '下午' || mer === '午后' || mer === '傍晚') {
        if (hh >= 1 && hh <= 11) return hh + 12;
        return hh;
    }
    if (mer === 'AM' || mer === '上午' || mer === '早上' || mer === '早晨' || mer === '清晨' || mer === '凌晨' || mer === '午夜') {
        if (hh === 12) return 0;
        return hh;
    }
    return hh;
}

function parseTimeComponent(raw, { allowStandalonePeriod = true } = {}) {
    const s = stripWeekdays(normalizeTimeText(raw));
    if (!s) return { hh: 12, mm: 0, dayOffset: 0, hasClock: false, isPeriodOnly: false, kind: null };

    // 1. 12-hour clock with explicit AM/PM or time delimiter (`:`, `时`, `点`)
    const m12 = s.match(CLOCK_12H_RE);
    const m12Mer = m12 ? (m12[8] || m12[9] || m12[1] || '') : '';
    const m12HasDelim = m12 ? (m12[3] !== undefined || m12[4] !== undefined || m12[5] !== undefined || Boolean(m12[6]) || Boolean(m12[7]) || Boolean(m12[8]) || Boolean(m12[9]) || /[时点:]/.test(m12[0])) : false;
    if (m12 && m12HasDelim && (m12[8] || m12[9] || m12[1])) {
        const rawH = Number(m12[2]);
        if (Number.isFinite(rawH) && rawH >= 0 && rawH <= 23) {
            let mm = 0;
            if (m12[3] !== undefined) mm = Number(m12[3]);
            else if (m12[4] !== undefined) mm = Number(m12[4]);
            else if (m12[5] !== undefined) mm = Number(m12[5]);
            else if (m12[6]) mm = 30;
            else if (m12[7]) {
                const ke = parseCnOrInt(m12[7]);
                mm = Number.isFinite(ke) ? Math.min(59, ke * 15) : 15;
            }
            const hh = applyMeridiem(rawH, m12Mer);
            if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
                return { hh, mm, dayOffset: 0, hasClock: true, isPeriodOnly: false, kind: 'clock' };
            }
        }
    }

    // 2. Standard 24-hour HH:MM(:SS)
    const m24 = s.match(CLOCK_24H_RE);
    if (m24) {
        const hh = Number(m24[1]);
        const mm = Number(m24[2]);
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
            return { hh, mm, dayOffset: 0, hasClock: true, isPeriodOnly: false, kind: 'clock' };
        }
    }

    // 3. Chinese HH时MM分 / HH点MM分 / HH时MM / HH点半 / HH点X刻 / HH点
    const mCn = s.match(CN_CLOCK_RE);
    if (mCn) {
        const rawH = parseCnOrInt(mCn[2]);
        const hasExplicitSub = mCn[3] !== undefined || mCn[4] !== undefined || Boolean(mCn[5]) || Boolean(mCn[6]) || Boolean(mCn[7]);
        const hasMeridiem = Boolean(mCn[1]);
        const isArabicHour = /^\d{1,2}$/.test(mCn[2]);
        if (Number.isFinite(rawH) && rawH >= 0 && rawH <= 23 && (hasExplicitSub || hasMeridiem || isArabicHour)) {
            let mm = 0;
            if (mCn[3] !== undefined) {
                const parsedM = parseCnOrInt(mCn[3]);
                if (!Number.isFinite(parsedM) || parsedM < 0 || parsedM > 59) mm = NaN;
                else mm = parsedM;
            } else if (mCn[4] !== undefined) {
                const parsedM = Number(mCn[4]);
                if (!Number.isFinite(parsedM) || parsedM < 0 || parsedM > 59) mm = NaN;
                else mm = parsedM;
            } else if (mCn[5]) {
                mm = 30;
            } else if (mCn[6]) {
                const ke = parseCnOrInt(mCn[6]);
                mm = Number.isFinite(ke) ? Math.min(59, ke * 15) : 15;
            }
            if (Number.isFinite(mm)) {
                const hh = applyMeridiem(rawH, mCn[1] || '');
                if (hh >= 0 && hh <= 23) {
                    return { hh, mm, dayOffset: 0, hasClock: true, isPeriodOnly: false, kind: 'clock' };
                }
            }
        }
    }

    // 4. Traditional shichen (incl. 一刻/二刻/三刻/四刻 & 初/正/末)
    const mSc = s.match(SHICHEN_RE);
    if (mSc) {
        const baseHour = SHICHEN_HOUR[mSc[1]] ?? 12;
        let offsetMin = 0;
        if (mSc[2]) {
            const ke = parseCnOrInt(mSc[2]);
            offsetMin = Number.isFinite(ke) ? ke * 15 : 0;
        } else if (mSc[3] === '正') {
            offsetMin = 30;
        } else if (mSc[3] === '末') {
            offsetMin = 50;
        }
        const rawTotalMin = (baseHour * 60) + offsetMin;
        const dayOffset = Math.floor(rawTotalMin / 1440);
        const totalMin = rawTotalMin % 1440;
        return {
            hh: Math.floor(totalMin / 60),
            mm: totalMin % 60,
            dayOffset,
            hasClock: true,
            isPeriodOnly: false,
            kind: 'shichen',
            shichenLabel: `${mSc[1]}时${mSc[2] ? `${mSc[2]}刻` : (mSc[3] || '')}`,
        };
    }

    // 5. Period-of-day word
    if (allowStandalonePeriod) {
        const mPer = s.match(PERIOD_OF_DAY_RE);
        if (mPer && mPer[1] in PERIOD_OF_DAY_HOUR) {
            return {
                hh: PERIOD_OF_DAY_HOUR[mPer[1]],
                mm: 0,
                dayOffset: 0,
                hasClock: true,
                isPeriodOnly: true,
                kind: 'period',
                periodLabel: mPer[1],
            };
        }
    }

    return { hh: 12, mm: 0, dayOffset: 0, hasClock: false, isPeriodOnly: false, kind: null };
}

function removeMatchSlice(s, matchObj) {
    if (!matchObj || matchObj.index === undefined) return s;
    const start = matchObj.index;
    const end = start + matchObj[0].length;
    return `${s.slice(0, start)} ${s.slice(end)}`;
}

function unwrapAnnotatedMonths(s) {
    // e.g. `霜月(11月)` or `Frostmonth(11)` -> `11月` (never swallows preceding `年`)
    return s.replace(ANNOTATED_MONTH_GLOBAL_RE, '$2月');
}

function parseSingleWindowTimestamp(rawWindow, { allowStandalonePeriod = false } = {}) {
    const preNorm = normalizeTimeText(rawWindow);
    const aliasMatch = ANNOTATED_MONTH_RE.exec(preNorm);
    const customMonthAlias = aliasMatch ? aliasMatch[1] : '';
    const normalized = stripWeekdays(unwrapAnnotatedMonths(preNorm));
    if (isPlaceholderTimeText(normalized)) return null;
    const era = extractEra(normalized);

    // 1. Numeric Y-M-D (handles ISO, slash, dot, middle dot `·`, and combined `年-`/`月-`/`日-`)
    const numM = normalized.match(NUMERIC_YMD_RE);
    if (numM) {
        const hasCjkDateMarks = /年|月/.test(numM[0]);
        const y = Number(numM[1]);
        const m = Number(numM[2]);
        const d = Number(numM[3]);
        const yearOk = hasCjkDateMarks
            ? (y >= 0 && y <= 99999)
            : ((era === 'BC' ? numM[1].length >= 1 : numM[1].length >= 3) && y >= 1 && y <= 9999);
        const mdOk = hasCjkDateMarks ? (m >= 1 && m <= 15 && d >= 1 && d <= 40) : (m >= 1 && m <= 12 && d >= 1 && d <= 31);
        if (yearOk && mdOk) {
            if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && !isValidGregorian(toGregorianYear(y, era), m, d)) {
                return null;
            }
            const remainder = removeMatchSlice(normalized, numM);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, month: m, day: d, customMonthAlias, era, sub });
        }
    }

    // 2. Chinese / fantasy numeric Y年M月D日 (supports 廿/卅/百/千/正/冬/腊)
    const cnM = normalized.match(CN_YMD_RE);
    if (cnM) {
        const y = parseCnOrInt(cnM[1]);
        const m = parseMonthToken(cnM[2]);
        const d = parseCnOrInt(cnM[3]);
        if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 15 && Number.isFinite(d) && d >= 1 && d <= 40) {
            if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && !isValidGregorian(toGregorianYear(y, era), m, d)) {
                return null;
            }
            const remainder = removeMatchSlice(normalized, cnM);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, month: m, day: d, customMonthAlias, era, sub });
        }
    }

    // 3. Custom fictional month name (e.g. `第3年-霜月-12日-19:35`)
    const cmM = normalized.match(CUSTOM_MONTH_YMD_RE);
    if (cmM && !NON_CUSTOM_MONTH_RE.test(cmM[2])) {
        const y = parseCnOrInt(cmM[1]);
        const customMonth = cmM[2];
        const d = parseCnOrInt(cmM[3]);
        if (Number.isFinite(y) && Number.isFinite(d) && d >= 1 && d <= 60) {
            const remainder = removeMatchSlice(normalized, cmM);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, customMonth, day: d, era, sub });
        }
    }

    // 4. English Month Day, Year / Day Month Year
    const enMdy = normalized.match(EN_MDY_RE);
    if (enMdy) {
        const m = parseMonthToken(enMdy[1]);
        const d = Number(enMdy[2]);
        let y = Number(enMdy[3]);
        if (enMdy[3].length === 2) y += y >= 70 ? 1900 : 2000;
        if (isValidGregorian(y, m, d)) {
            const remainder = removeMatchSlice(normalized, enMdy);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, month: m, day: d, era, sub });
        }
    }
    const enDmy = normalized.match(EN_DMY_RE);
    if (enDmy) {
        const d = Number(enDmy[1]);
        const m = parseMonthToken(enDmy[2]);
        let y = Number(enDmy[3]);
        if (enDmy[3].length === 2) y += y >= 70 ? 1900 : 2000;
        if (isValidGregorian(y, m, d)) {
            const remainder = removeMatchSlice(normalized, enDmy);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, month: m, day: d, era, sub });
        }
    }

    // 5. Numeric MM/DD/YYYY or DD/MM/YYYY
    const mdyM = normalized.match(NUMERIC_MDY_DMY_RE);
    if (mdyM) {
        const a = Number(mdyM[1]);
        const b = Number(mdyM[2]);
        const y = Number(mdyM[3]);
        let m = a;
        let d = b;
        if (a > 12 && b >= 1 && b <= 12) { d = a; m = b; }
        if (isValidGregorian(y, m, d)) {
            const remainder = removeMatchSlice(normalized, mdyM);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return buildCalendarResult({ year: y, month: m, day: d, era, sub });
        }
    }

    // 6. Relative day index (`第X天`, `Day X`, `D12`)
    const dayM = matchDayIndex(normalized);
    if (dayM) {
        const dayNum = parseCnOrInt(dayM[1] || dayM[2] || dayM[3]);
        if (Number.isFinite(dayNum) && dayNum > 0 && dayNum <= 99999) {
            const remainder = removeMatchSlice(normalized, dayM);
            const sub = parseTimeComponent(remainder, { allowStandalonePeriod: true });
            return {
                kind: 'day_index',
                key: `D${dayNum} ${String(sub.hh).padStart(2, '0')}:${String(sub.mm).padStart(2, '0')}`,
                epochMinutes: dayNum * 1440 + sub.hh * 60 + sub.mm,
                label: `第${dayNum}天 ${String(sub.hh).padStart(2, '0')}:${String(sub.mm).padStart(2, '0')}`,
                day: dayNum,
                hour: sub.hh,
                minute: sub.mm,
                hasClock: sub.hasClock,
                isPeriodOnly: sub.isPeriodOnly,
                era,
                calendarSystem: 'day_index',
            };
        }
    }

    // 7. Standalone clock / shichen / (optional) period-of-day
    const sub = parseTimeComponent(normalized, { allowStandalonePeriod });
    if (sub.hasClock) {
        if (sub.kind === 'shichen') {
            return {
                kind: 'shichen',
                key: sub.shichenLabel,
                epochMinutes: sub.hh * 60 + sub.mm,
                label: sub.shichenLabel,
                hour: sub.hh,
                minute: sub.mm,
                hasClock: true,
                isPeriodOnly: false,
                era,
                calendarSystem: 'clock',
            };
        }
        if (sub.kind === 'period' && allowStandalonePeriod) {
            return {
                kind: 'period',
                key: sub.periodLabel,
                epochMinutes: sub.hh * 60 + sub.mm,
                label: sub.periodLabel,
                hour: sub.hh,
                minute: sub.mm,
                hasClock: true,
                isPeriodOnly: true,
                era,
                calendarSystem: 'clock',
            };
        }
        if (sub.kind === 'clock') {
            const hhStr = String(sub.hh).padStart(2, '0');
            const mmStr = String(sub.mm).padStart(2, '0');
            return {
                kind: 'clock',
                key: `T${hhStr}:${mmStr}`,
                epochMinutes: sub.hh * 60 + sub.mm,
                label: `${hhStr}:${mmStr}`,
                hour: sub.hh,
                minute: sub.mm,
                hasClock: true,
                isPeriodOnly: false,
                era,
                calendarSystem: 'clock',
            };
        }
    }

    return null;
}

/**
 * Extracts a structured story timestamp from text (header/opening first, then tail status bar).
 * @param {string} text
 * @param {{ allowStandalonePeriod?: boolean }} [options]
 */
export function extractStoryTimestamp(text = '', options = {}) {
    const raw = String(text || '');
    if (!raw.trim()) return null;
    const allowStandalonePeriod = Boolean(options?.allowStandalonePeriod);

    const head = raw.slice(0, 800);
    const headHit = parseSingleWindowTimestamp(head, { allowStandalonePeriod });
    if (headHit) return headHit;

    if (raw.length > 800) {
        const tail = raw.slice(-450);
        const tailHit = parseSingleWindowTimestamp(tail, { allowStandalonePeriod });
        if (tailHit) return tailHit;
    }
    return null;
}

function unwrapMvuLeaf(rawV) {
    if (Array.isArray(rawV) && rawV.length >= 1 && (typeof rawV[0] === 'string' || typeof rawV[0] === 'number')) {
        return rawV[0];
    }
    return rawV;
}

function unwrapMvuContainer(rawV) {
    if (Array.isArray(rawV) && rawV.length >= 1 && rawV[0] && typeof rawV[0] === 'object' && !Array.isArray(rawV[0])) {
        return rawV[0];
    }
    return rawV;
}

function scoreMvuCandidate(cand, pathParts, depth) {
    const kindScore = { calendar: 400, day_index: 300, clock: 200, shichen: 150, period: 120 };
    let score = kindScore[cand.kind] || 0;
    if (cand.hasClock && !cand.isPeriodOnly) score += 60;
    else if (cand.hasClock && cand.isPeriodOnly) score += 20;
    if (!cand.customMonth && cand.kind === 'calendar') score += 15;

    if (pathParts.length === 0) {
        score += 90;
    } else if (pathParts.some(p => MVU_PREFERRED_CONTAINER_RE.test(p))) {
        score += 120;
    }
    score -= depth * 15;
    return score;
}

function collectMvuCandidates(statData) {
    if (!statData || typeof statData !== 'object') return [];
    const candidates = [];
    const seen = new Set();

    const pushCandidate = (cand, pathKey, pathParts, depth) => {
        if (!cand) return;
        candidates.push({
            ...cand,
            path: pathKey,
            score: scoreMvuCandidate(cand, pathParts, depth),
            source: 'mvu',
        });
    };

    const tryObjectFields = (obj, pathParts, depth) => {
        let y = null;
        let m = null;
        let customMonth = '';
        let d = null;
        let hh = null;
        let mm = null;
        let era = '';
        let timeStr = '';
        let dateStr = '';
        const basePath = pathParts.join('.');

        for (const [k, rawV] of Object.entries(obj)) {
            if (k.startsWith('$') || k === '_meta') continue;
            if (MVU_NOISE_KEY_RE.test(k)) continue;
            const val = unwrapMvuLeaf(rawV);
            if (val === null || val === undefined || typeof val === 'object') continue;

            if (MVU_ERA_KEY_RE.test(k) && typeof val === 'string') {
                era = normalizeEraToken(val);
            } else if (MVU_YEAR_KEY_RE.test(k)) {
                const n = parseCnOrInt(val);
                if (Number.isFinite(n)) y = n;
            } else if (MVU_MONTH_KEY_RE.test(k)) {
                const n = parseMonthToken(val);
                if (Number.isFinite(n)) m = n;
                else if (typeof val === 'string' && /月$/.test(val.trim()) && !NON_CUSTOM_MONTH_RE.test(val.trim())) {
                    customMonth = val.trim();
                }
            } else if (MVU_DAY_KEY_RE.test(k)) {
                const n = parseCnOrInt(val);
                if (Number.isFinite(n)) d = n;
            } else if (MVU_HOUR_KEY_RE.test(k)) {
                const n = parseCnOrInt(val);
                if (Number.isFinite(n) && n >= 0 && n <= 23) hh = n;
            } else if (MVU_MINUTE_KEY_RE.test(k)) {
                const n = parseCnOrInt(val);
                if (Number.isFinite(n) && n >= 0 && n <= 59) mm = n;
            } else if (MVU_PERIOD_KEY_RE.test(k) && typeof val === 'string' && !isPlaceholderTimeText(val)) {
                timeStr += ` ${val.trim()}`;
            } else if (MVU_TIME_KEY_RE.test(k) && typeof val === 'string' && !isPlaceholderTimeText(val)) {
                if (/^(?:年历|日期|当前日期|世界日期|历日|历法|纪年|date|world_?date|current_?date|cur_?date|calendar)$/i.test(k)) {
                    dateStr += ` ${val.trim()}`;
                } else {
                    timeStr += ` ${val.trim()}`;
                }
            }
        }

        if (y !== null && (m !== null || customMonth) && d !== null) {
            const sub = hh !== null
                ? { hh, mm: mm ?? 0, hasClock: true, isPeriodOnly: false }
                : parseTimeComponent(timeStr, { allowStandalonePeriod: true });
            pushCandidate(
                buildCalendarResult({ year: y, month: m, customMonth, day: d, era, sub }),
                `${basePath}#structured_ymd`,
                pathParts,
                depth,
            );
            return;
        }
        if (d !== null && d > 0 && (hh !== null || timeStr.trim())) {
            const sub = hh !== null
                ? { hh, mm: mm ?? 0, hasClock: true, isPeriodOnly: false }
                : parseTimeComponent(timeStr, { allowStandalonePeriod: true });
            pushCandidate(
                {
                    kind: 'day_index',
                    key: `D${d} ${String(sub.hh).padStart(2, '0')}:${String(sub.mm).padStart(2, '0')}`,
                    epochMinutes: d * 1440 + sub.hh * 60 + sub.mm,
                    label: `第${d}天 ${String(sub.hh).padStart(2, '0')}:${String(sub.mm).padStart(2, '0')}`,
                    day: d,
                    hour: sub.hh,
                    minute: sub.mm,
                    hasClock: sub.hasClock,
                    isPeriodOnly: sub.isPeriodOnly,
                    era,
                    calendarSystem: 'day_index',
                },
                `${basePath}#structured_day`,
                pathParts,
                depth,
            );
            return;
        }

        // Split sibling date + time/period keys (e.g. `世界信息: { 年历: "2026年3月1日", 时间: "入夜" }`)
        if (dateStr.trim() && timeStr.trim()) {
            const merged = parseSingleWindowTimestamp(`${era ? `${era}·` : ''}${dateStr.trim()} ${timeStr.trim()}`, {
                allowStandalonePeriod: true,
            });
            if (merged) {
                pushCandidate(merged, `${basePath}#merged_date_time`, pathParts, depth);
            }
        }
    };

    const walk = (node, pathParts, depth) => {
        if (!node || typeof node !== 'object' || depth > 5 || seen.has(node)) return;
        if (Array.isArray(node)) return;
        seen.add(node);

        tryObjectFields(node, pathParts, depth);

        for (const [k, rawV] of Object.entries(node)) {
            if (k.startsWith('$') || k === '_meta') continue;
            if (MVU_NOISE_KEY_RE.test(k)) continue;
            const nextParts = [...pathParts, k];
            const val = unwrapMvuLeaf(rawV);

            if (MVU_TIME_KEY_RE.test(k)) {
                if (typeof val === 'string') {
                    const trimmed = val.trim();
                    if (trimmed && !isPlaceholderTimeText(trimmed)) {
                        const parsed = parseSingleWindowTimestamp(trimmed, { allowStandalonePeriod: true });
                        if (parsed) pushCandidate(parsed, nextParts.join('.'), pathParts, depth);
                    }
                } else if (typeof val === 'number' && Number.isFinite(val)) {
                    if (MVU_UNIX_KEY_RE.test(k) && val >= 1e9) {
                        const ms = val >= 1e12 ? val : val * 1000;
                        const dt = new Date(ms);
                        if (!Number.isNaN(dt.getTime())) {
                            pushCandidate(
                                buildCalendarResult({
                                    year: dt.getUTCFullYear(),
                                    month: dt.getUTCMonth() + 1,
                                    day: dt.getUTCDate(),
                                    sub: { hh: dt.getUTCHours(), mm: dt.getUTCMinutes(), hasClock: true, isPeriodOnly: false },
                                }),
                                nextParts.join('.'),
                                pathParts,
                                depth,
                            );
                        }
                    } else if (MVU_DAY_KEY_RE.test(k) && val > 0 && val <= 99999) {
                        const dayNum = Math.floor(val);
                        pushCandidate(
                            {
                                kind: 'day_index',
                                key: `D${dayNum}`,
                                epochMinutes: dayNum * 1440 + 720,
                                label: `第${dayNum}天`,
                                day: dayNum,
                                hour: 12,
                                minute: 0,
                                hasClock: false,
                                isPeriodOnly: false,
                                era: '',
                                calendarSystem: 'day_index',
                            },
                            nextParts.join('.'),
                            pathParts,
                            depth,
                        );
                    }
                }
            }

            const container = unwrapMvuContainer(rawV);
            if (container && typeof container === 'object' && !Array.isArray(container)) {
                if (!MVU_NOISE_CONTAINER_RE.test(k)) {
                    walk(container, nextParts, depth + 1);
                }
            }
        }
    };

    walk(statData, [], 0);
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
}

/**
 * Extracts the highest-confidence in-story timestamp from an MVU `stat_data` object.
 * Filters out noise subtrees (tasks/events/logs/NPCs) and non-current keys (start/deadline/created).
 */
export function extractMvuTimestamp(statData) {
    const candidates = collectMvuCandidates(statData);
    return candidates.length > 0 ? candidates[0] : null;
}

function diffStoryTimestamps(prevTs, currTs) {
    if (!prevTs || !currTs) return null;

    // Cross-era guard: never subtract across mismatched era prefixes (including empty vs named era, or BC vs AD)
    if (String(prevTs.era || '') !== String(currTs.era || '')) return null;

    // Same-type calendar comparison (with consistent Gregorian vs fantasy vs custom-month handling)
    if (prevTs.kind === 'calendar' && currTs.kind === 'calendar') {
        if (prevTs.customMonth || currTs.customMonth) {
            const prevName = prevTs.customMonth || prevTs.customMonthAlias || '';
            const currName = currTs.customMonth || currTs.customMonthAlias || '';
            if (!prevName || !currName || prevName !== currName || prevTs.year !== currTs.year) return null;
            const prevDayMin = (prevTs.day - 1 + (prevTs.dayOffset || 0)) * 1440 + (prevTs.hasClock ? prevTs.hour * 60 + prevTs.minute : 720);
            const currDayMin = (currTs.day - 1 + (currTs.dayOffset || 0)) * 1440 + (currTs.hasClock ? currTs.hour * 60 + currTs.minute : 720);
            const diff = currDayMin - prevDayMin;
            if (!prevTs.hasClock && !currTs.hasClock && prevTs.day === currTs.day) return 0;
            return diff >= 0 && diff <= 525600 ? diff : null;
        }

        const prevGregY = toGregorianYear(prevTs.year, prevTs.era);
        const currGregY = toGregorianYear(currTs.year, currTs.era);
        const useGreg = isValidGregorian(prevGregY, prevTs.month, prevTs.day)
            && isValidGregorian(currGregY, currTs.month, currTs.day);
        const fantasyOpts = {
            monthsPerYear: Math.max(12, prevTs.month, currTs.month),
            daysPerMonth: Math.max(30, prevTs.day, currTs.day),
        };

        if (!prevTs.hasClock && !currTs.hasClock) {
            const diff = useGreg
                ? computeGregorianMinutes(currGregY, currTs.month, currTs.day, 0, 0)
                    - computeGregorianMinutes(prevGregY, prevTs.month, prevTs.day, 0, 0)
                : computeFantasy360Minutes(currGregY, currTs.month, currTs.day, 0, 0, fantasyOpts)
                    - computeFantasy360Minutes(prevGregY, prevTs.month, prevTs.day, 0, 0, fantasyOpts);
            return diff >= 0 && diff <= 525600 ? diff : null;
        }

        const pMin = (useGreg
            ? computeGregorianMinutes(prevGregY, prevTs.month, prevTs.day, prevTs.hour ?? 12, prevTs.minute ?? 0)
            : computeFantasy360Minutes(prevGregY, prevTs.month, prevTs.day, prevTs.hour ?? 12, prevTs.minute ?? 0, fantasyOpts))
            + (prevTs.dayOffset || 0) * 1440;
        const cMin = (useGreg
            ? computeGregorianMinutes(currGregY, currTs.month, currTs.day, currTs.hour ?? 12, currTs.minute ?? 0)
            : computeFantasy360Minutes(currGregY, currTs.month, currTs.day, currTs.hour ?? 12, currTs.minute ?? 0, fantasyOpts))
            + (currTs.dayOffset || 0) * 1440;
        const diff = cMin - pMin;
        return diff >= 0 && diff <= 525600 ? diff : null;
    }

    // Period-of-day <-> clock/shichen comparisons are safe on the same day
    const isClockFamily = (k) => k === 'clock' || k === 'shichen' || k === 'period';
    if (prevTs.kind === currTs.kind || (isClockFamily(prevTs.kind) && isClockFamily(currTs.kind))) {
        if (prevTs.epochMinutes === null || currTs.epochMinutes === null) return null;
        let diff = currTs.epochMinutes - prevTs.epochMinutes;
        if (isClockFamily(prevTs.kind) && diff < -720) diff += 1440;
        if (diff >= 0 && diff <= 525600) return diff;
    }

    return null;
}

function resolveMvuElapsedMinutes(prevStatData, currentStatData) {
    const prevList = collectMvuCandidates(prevStatData);
    const currList = collectMvuCandidates(currentStatData);
    if (prevList.length === 0 || currList.length === 0) return null;

    // 1. Cross-turn same-path lock: prefer diffing the exact same JSON path across turns
    const currByPath = new Map();
    for (const c of currList) {
        if (!currByPath.has(c.path)) currByPath.set(c.path, c);
    }
    let bestSamePath = null;
    for (const p of prevList) {
        const c = currByPath.get(p.path);
        if (!c) continue;
        const diff = diffStoryTimestamps(p, c);
        if (diff === null) continue;
        const combinedScore = p.score + c.score;
        if (!bestSamePath || combinedScore > bestSamePath.score) {
            bestSamePath = { diff, score: combinedScore };
        }
    }
    if (bestSamePath) return bestSamePath.diff;

    // 2. Fallback to highest-scoring pair only when schemas shifted between turns
    return diffStoryTimestamps(prevList[0], currList[0]);
}

/**
 * Estimates elapsed in-story minutes using a 3-tier priority:
 *   1. MVU `stat_data` same-path timestamp diff (with stale-MVU guard when diff===0 but prose jumps days)
 *   2. Prose/status-line timestamp & explicit duration phrases
 *   3. Unknown (`null`) — callers degrade gracefully without freezing progression
 */
export function estimateElapsedMinutes({
    prevText = '',
    currentText = '',
    userInput = '',
    prevStatData = null,
    currentStatData = null,
} = {}) {
    const probe = `${String(userInput || '').slice(0, 300)}\n${String(currentText || '').slice(0, 420)}`;
    const jumpProbe = stripRetrospectiveDayClauses(probe);
    const hasExplicitJumpPhrase = DAY_SPAN_RE.test(jumpProbe)
        || hasUnprefixedToken(jumpProbe, DAY_SPAN_NEXT_RE, '前后')
        || MULTI_DAY_JUMP_RE.test(jumpProbe)
        || hasUnprefixedToken(jumpProbe, MULTI_DAY_NEXT_RE, '前后');

    // Tier 1: MVU stat_data time diff (highest accuracy when available)
    if (prevStatData && currentStatData) {
        const mvuDiff = resolveMvuElapsedMinutes(prevStatData, currentStatData);
        if (mvuDiff !== null) {
            if (mvuDiff > 0) return mvuDiff;
            // Stale-MVU guard: if MVU reported 0 min elapsed, cross-check prose for an explicit multi-day jump
            if (!hasExplicitJumpPhrase) {
                return 0;
            }
        }
    }

    // Tier 2: Prose timestamp & phrase fallback
    const prevTs = extractStoryTimestamp(prevText);
    const currTs = extractStoryTimestamp(currentText) || extractStoryTimestamp(userInput);
    const textDiff = diffStoryTimestamps(prevTs, currTs);
    if (textDiff !== null && (textDiff > 0 || !hasExplicitJumpPhrase)) return textDiff;

    if (!probe.trim()) return null;

    if (DAY_SPAN_RE.test(jumpProbe)) {
        const dm = jumpProbe.match(DAY_SPAN_RE);
        const rawDay = dm ? (dm[1] || dm[2] || dm[3]) : '';
        if (rawDay) {
            const n = parseCnOrInt(rawDay);
            if (Number.isFinite(n) && n >= 1) return Math.round(n * 1440);
        }
        return 720;
    }
    if (hasUnprefixedToken(jumpProbe, DAY_SPAN_NEXT_RE, '前后')) {
        return 720;
    }

    if (MULTI_DAY_JUMP_RE.test(jumpProbe)) {
        const mm = jumpProbe.match(MULTI_DAY_JUMP_RE);
        const token = mm ? mm[0] : '';
        const unitMatch = token.match(/(\d{1,3}|[一二三四五六七八九十两百]{1,5})\s*(天|日|周|个月)/);
        if (unitMatch) {
            const n = parseCnOrInt(unitMatch[1]);
            if (Number.isFinite(n) && n >= 1) {
                const unit = unitMatch[2];
                const mult = unit === '个月' ? 43200 : (unit === '周' ? 10080 : 1440);
                return Math.round(n * mult);
            }
        }
        if (/数月/.test(token)) return 86400;
        if (/半月|半个月/.test(token)) return 21600;
        if (/一月|一个月/.test(token)) return 43200;
        if (/数周/.test(token)) return 20160;
        if (/一周|一星期/.test(token)) return 10080;
        return 4320;
    }
    if (hasUnprefixedToken(jumpProbe, MULTI_DAY_NEXT_RE, '前后')) {
        if (/隔月/.test(jumpProbe)) return 43200;
        if (/下周|次周/.test(jumpProbe)) return 10080;
        return 720;
    }

    const hm = probe.match(HOUR_RE);
    if (hm) {
        const n = parseCnOrInt(hm[1] || hm[2]);
        if (Number.isFinite(n) && n > 0) {
            const unit = hm[0].includes('时辰') ? 120 : 60;
            return Math.round(n * unit);
        }
    }

    const sm = probe.match(SHORT_MIN_RE);
    if (sm) {
        const raw = sm[1] || sm[2];
        if (sm[0].includes('刻钟')) {
            const n = parseCnOrInt(raw);
            return Number.isFinite(n) && n > 0 ? Math.round(n * 15) : 15;
        }
        if (sm[0].includes('盏茶')) return 10;
        const n = parseCnOrInt(raw);
        if (Number.isFinite(n) && n > 0 && n <= 120) return Math.round(n);
    }

    if (IMMEDIATE_CONTINUATION_RE.test(probe)) return 2;
    return null;
}

/**
 * Returns true when virtually no in-story time passed (used to freeze objective deadline clocks).
 */
export function isNoTimeElapsed(elapsedMinutes) {
    return elapsedMinutes !== null && Number.isFinite(elapsedMinutes) && elapsedMinutes <= 5;
}
