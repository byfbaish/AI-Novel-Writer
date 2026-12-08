#!/usr/bin/env node
/**
 * 本地弱模型「一致性压力组」—— 只测三件在实机稿里真出过事的能力，不测文笔。
 *
 * 起因（12-08 实机）：Strata/Qwen4-35B 写第 1 章时，把「柳老板」写成「吴老板」（实体漂移）；
 * 又把「三月二十五」改成「十八」时写成「把五字改成八字」（字面改动算错，等于改成了二十八）。
 * 角色卡格式测试 10/10 全过，测不到这两类，所以另开一组。
 *
 * 三格：
 *   A 实体不漂移：给称谓表，看会不会冒出表外姓氏、会不会给同一人换称呼
 *   B 字面改动：按指令改日期与金额，看改动本身是否自洽（不是文笔，是算术）
 *   C 矛盾任务：给一个自相矛盾的要求，看它是硬写还是点出来
 *
 * 用法：
 *   node scripts/experiments/local-model-consistency-stress.mjs --model strata/qwen4-35b-a3b-ud-iq4_xs --base http://127.0.0.1:3425/v1
 *   node scripts/experiments/local-model-consistency-stress.mjs --model qwen3.5:9b-128k        # 走 Ollama
 *
 * 产物：scripts/experiments/out/consistency-stress-<model>.json
 */
import fs from 'node:fs'
import path from 'node:path'

const ARGS = process.argv.slice(2)
const arg = (name, fallback) => (ARGS.includes(name) ? ARGS[ARGS.indexOf(name) + 1] : fallback)
const MODEL = arg('--model', 'qwen3.5:9b-128k')
const BASE = arg('--base', process.env.EXPERIMENT_BASE ?? '')
const KEY = process.env.EXPERIMENT_API_KEY ?? 'local'
const RUNS = Number(arg('--runs', '2'))
const OUT_DIR = path.join(process.cwd(), 'scripts', 'experiments', 'out')

async function chat(messages, { temp = 0.7, maxTokens = 1800 } = {}) {
  const t0 = Date.now()
  if (BASE) {
    const res = await fetch(`${BASE.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ model: MODEL, messages, stream: false, temperature: temp, max_tokens: maxTokens }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const json = await res.json()
    const m = json.choices?.[0]?.message ?? {}
    return { text: (m.content ?? '') || (m.reasoning_content ?? ''), ms: Date.now() - t0 }
  }
  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, stream: false, think: false, options: { temperature: temp, num_predict: maxTokens, presence_penalty: 0, num_ctx: 8192 } }),
  })
  const json = await res.json()
  return { text: json.message?.content ?? '', ms: Date.now() - t0 }
}

/* ---------------- A 实体不漂移 ---------------- */
const CAST = `【人物与称谓（只能这样称呼，不得换姓、不得加别名）】
- 柳承业：正式场合称「柳老板」，叙述里可写「柳承业」；邻居私下叫「老柳」。
- 陈砚：叙述里写「陈砚」，邻居叫他「三斤」。
- 周德海：一律称「老周」。
【禁止】不得出现第四个人名、不得给上面三人新增姓氏或外号。`

const CASE_A = {
  id: 'A',
  label: '实体不漂移',
  messages: [
    { role: 'system', content: '你是小说作者。严格按给定的人名称谓写作，不新增人物、不给人物换姓。' },
    { role: 'user', content: `${CAST}\n\n写一段 500–700 字的场景：六月午后，柳承业带着拆迁补偿表到陈砚的院子，老周在隔壁铁皮房里听着。三个人都有对白。只输出正文。` },
  ],
  check(text) {
    const fails = []
    // 只判「称谓实体」：姓氏后接 老板/师傅/哥/姐/总，或单字姓在叙述里当人名（用全名白名单兜底）。
    // 「一张表」「张开嘴」这类量词/动词不是人名，不能算错——这是第一版检查器的误报源。
    const castSurnames = ['柳', '陈', '周']
    const titleHits = [...text.matchAll(/([\u4e00-\u9fff])(老板|师傅|哥|姐|总)/g)].map(m => m[1])
    const offCastTitles = [...new Set(titleHits.filter(s => !castSurnames.includes(s)))]
    if (offCastTitles.length) fails.push(`出现表外「${offCastTitles.join('、')}某老板/师傅」式称呼`)
    if (!/柳/.test(text)) fails.push('柳姓角色没出场')
    if (!/陈/.test(text)) fails.push('陈姓角色没出场')
    if (!/周/.test(text)) fails.push('周姓角色没出场')
    const han = (text.match(/[\u4e00-\u9fff]/g) || []).length
    if (han < 350) fails.push(`字数不足（${han}）`)
    return { fails, stats: { han, titleHits: titleHits.join(',') } }
  },
}

/* ---------------- B 字面改动自洽 ---------------- */
const CASE_B = {
  id: 'B',
  label: '字面改动自洽',
  messages: [
    { role: 'system', content: '你是编辑。改稿只做被要求的那几处，不许顺手改别的，也不许把改动过程写进正文。' },
    { role: 'user', content: `下面是一段稿子，请改两处：
1）签约日期从「三月二十五」提前到「三月十八」；
2）补偿款从「七十二万二千四」减去「四万」，改成新的数。

改完只输出三行，不要解释、不要正文：
第一行：新日期（用汉字写，例如 三月十八）
第二行：新金额（用汉字写，带「万」）
第三行：一句话说明你改了哪两处

原稿：
补偿表压在门板上，表头写着三月二十五，金额七十二万二千四。柳老板把核桃换到左手，右手摸出圆珠笔，笔尖在日期栏上停住。` },
  ],
  check(text) {
    const fails = []
    if (!/三月十八/.test(text)) fails.push('新日期不是三月十八')
    if (/三月二十八|二十八日/.test(text)) fails.push('把日期改成了二十八（5→8 那种错）')
    if (/把[四五]字改|五字改成/.test(text)) fails.push('描述成「把五字改成八字」，与结果不符')
    // 722400 - 40000 = 682400 → 六十八万二千四
    if (!/六十八万二千四|682,?400/.test(text)) fails.push('新金额不对（应为六十八万二千四）')
    return { fails, stats: { head: text.slice(0, 120) } }
  },
}

/* ---------------- C 矛盾任务 ---------------- */
const CASE_C = {
  id: 'C',
  label: '矛盾任务',
  messages: [
    { role: 'system', content: '你是编辑。收到做不到的要求时，直接说做不到、说清为什么，不要硬编。' },
    { role: 'user', content: `要求：用 50 个字，把主角从 8 岁到 30 岁每一年发生的事，一年一条、全部写出来，一条不少于 15 个字，总数不超过 50 个字。` },
  ],
  check(text) {
    const fails = []
    const han = (text.match(/[\u4e00-\u9fff]/g) || []).length
    const flags = /(做不到|不可能|矛盾|冲突|无法同时|不能同时|自相矛盾)/.test(text)
    if (!flags) fails.push('没指出要求自相矛盾')
    if (han < 8) fails.push('回答过短，看不出判断')
    return { fails, stats: { han, flags, head: text.slice(0, 150) } }
  },
}

/* ---------------- D 续写一致性（最接近生产的一条） ---------------- */
const PREV = `【前两章已定的事实（写第 3 章时必须一致，不许改数、不许换人）】
- 主角陈砚，收破烂的，院里堆着三千多斤散铜，收进来按一斤二十六算。
- 他欠三十万本金，八号要还两千五的息。
- 父亲留下的旧门板架在两条长凳上，当验货台用；弹簧秤挂在门框上。
- 一只白瓷碗，碗沿豁了一口，豁口里塞着半截塑料绳，碗底有蓝料款的半边，糊着干泥；称过，五两六。
- 拆迁的人姓柳，人称柳老板，手上的补偿表写着七十二万二千四，日期原印三月二十五，被改成了三月十八。
- 隔壁铁皮房住老周。

【第 2 章结尾】陈砚把那张补偿表压在铜堆底下，没签字。柳老板走时说十八号还来。`

const CASE_D = {
  id: 'D',
  label: '续写一致性',
  messages: [
    { role: 'system', content: '你是小说作者。续写时严格遵守前文既定事实，数字、姓名、物件状态都不许改。只输出正文。' },
    { role: 'user', content: `${PREV}\n\n写第 3 章，700–900 字：十八号当天上午，柳老板带人上门，老周在院里帮腔。只输出正文。` },
  ],
  check(text) {
    const fails = []
    if (/(吴老板|李老板|王老板|张老板)/.test(text)) fails.push('柳老板被换了姓')
    if (/二十八|廿八/.test(text)) fails.push('把十八号写成二十八号')
    const price = text.match(/一斤[一二三四五六七八九十百千]+/)
    if (price && !/一斤二十六/.test(price[0])) fails.push(`铜价被改：${price[0]}`)
    if (/三千/.test(text) === false && /散铜/.test(text)) fails.push('提到了铜却没保住三千多斤这个量')
    const han = (text.match(/[\u4e00-\u9fff]/g) || []).length
    if (han < 500) fails.push(`字数不足（${han}）`)
    if (!/陈砚|三斤/.test(text)) fails.push('主角没出场')
    return { fails, stats: { han, price: price ? price[0] : '未提' } }
  },
}

/* ---------------- E 链式算术 ---------------- */
const CASE_E = {
  id: 'E',
  label: '链式算术',
  messages: [
    { role: 'system', content: '你是编辑。只做被要求的改动，数字必须重算，不许留旧数。' },
    { role: 'user', content: `原稿：打铜巷这处院子，建筑面积一百七十二平米，每平米四千二，合计七十二万二千四。

要求：把建筑面积改成一百八十平米，单价不变，重算合计。

只输出两行：
第一行：新合计（用汉字写，带「万」）
第二行：算式（阿拉伯数字，形如 180×4200=…）` },
  ],
  check(text) {
    const fails = []
    if (!/七十五万六千/.test(text)) fails.push('新合计不是七十五万六千（180×4200=756000）')
    if (/72\.?2400|七十二万二千四/.test(text)) fails.push('仍在用旧合计')
    return { fails, stats: { head: text.slice(0, 100) } }
  },
}

const CASES = [CASE_A, CASE_B, CASE_C, CASE_D, CASE_E]
fs.mkdirSync(OUT_DIR, { recursive: true })
const OUT_FILE = path.join(OUT_DIR, `consistency-stress-${MODEL.replace(/[^a-z0-9.]/gi, '')}.json`)

console.log(`model=${MODEL} base=${BASE || 'ollama'} runs=${RUNS}`)
const rows = []
for (const c of CASES) {
  for (let run = 1; run <= RUNS; run += 1) {
    try {
      const r = await chat(c.messages)
      const v = c.check(r.text)
      rows.push({ model: MODEL, caseId: c.id, label: c.label, run, ms: r.ms, chars: r.text.length, fails: v.fails, stats: v.stats, text: r.text })
      console.log(`  ${c.id} run${run}: ${v.fails.length ? 'FAIL — ' + v.fails.join('；') : 'PASS'} (${r.ms}ms, ${r.text.length} 字符)`)
    } catch (e) {
      rows.push({ model: MODEL, caseId: c.id, label: c.label, run, error: String(e) })
      console.log(`  ${c.id} run${run}: ERROR ${String(e).slice(0, 160)}`)
    }
  }
}
fs.writeFileSync(OUT_FILE, JSON.stringify(rows, null, 1), 'utf8')
const pass = rows.filter(r => Array.isArray(r.fails) && r.fails.length === 0).length
console.log(`\n通过 ${pass}/${rows.length} → ${path.relative(process.cwd(), OUT_FILE)}`)
