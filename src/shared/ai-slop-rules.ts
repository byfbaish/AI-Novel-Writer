/**
 * 【AI 味硬规则】规则块（CARD-1205 第一层闸门）。
 *
 * **只导出常量，不含逻辑**：本文件不判、不扫、不统计，只提供进材料块与首稿请求的那段文本。
 * 命中判定在 `ai-slop-scan.ts`（74 条纯正则表），落盘在 `electron/services/ai-slop-scan-log.ts`。
 *
 * ## 位置（不许挪）
 *
 * 紧接【叙述语域】之后、【文风要求】之前。首稿由
 * `injectAiSlopRulesIntoInitialPrompt()` 按语序插入；续写 / 压缩由
 * `draftAuthorMaterialBlock` 直接拼在语域块与文风标题之间。
 * **不得**放到【文风适用边界】之后 —— 那句「文风仅用于选择表达方式…无需逐条强行兑现」
 * 会把整块降权成文风偏好（`generate-draft.command.ts:779-781`）。
 *
 * ## 体例（为什么只有 7 族带反例）
 *
 * 带反例的 7 族（B1 / B3 / B4 / B7 / B10 / B14 / B15）正好覆盖扫描表里可正则化的族，
 * 也是 74 条里的绝大多数；其余 7 族（B2 / B5 / B6 / B8 / B11 / B12 / B13）正则判不了，
 * 规则句 + 替换方向已够用，多给反例只是挤上下文。
 * B9 属「与语域块重叠、只留规则句」：第 1 章真句「拎秤那只手…硌完了才松开」已作为示例
 * 写进【叙述语域】块，此处重复会在同一轮里装载两遍同一句。
 *
 * B14 的「反例」是**改写说明**，不是语料真句（调研件只给了类型标签「三连形容词」）：
 * 按裁定 R7 标为「非语料·改写说明」，不加引号冒充原文；第 1 章出稿后另开小卡换真句。
 *
 * ## 预算
 *
 * 中文块 ≤ 1,500 字符（任务书 §2.4 上限）。超了先删反例，不许删规则句。
 */
export const AI_SLOP_RULES_BLOCK_ZH = `【AI 味硬规则】
以下十五条是写正文时的硬规则。每条先看规则句，再看替换方向；带反例的族，反例是本作里已经出现过的写法，出现即视为该条失败。

B1 器官轮岗：写情绪先写这个人此刻在做什么；器官反应最多留一处，且必须与动作同时发生。替换方向：用「手上动作 + 一句结果」代替面部特写。反例：「眸色一沉」「指节发白」。
B2 部位轮岗制：一章之内不轮流写眼底、指尖、脊背、喉咙、胃部；同一部位重复出现即换写法。替换方向：同一情绪只落一个部位，其余交给动作与对白。
B3 万能量词／占位：量词要落到具体物；说不清的东西就写清它是什么，写不清就不写。替换方向：「一丝凉意」→「后颈那股凉」。反例：「有种东西碎了」。
B4 比喻套式：比喻只用眼前看得见的东西比；成套比喻（无形的手、溺水浮木、绷紧的弦）不用。替换方向：拿本章出现过的物件做比。反例：「像溺水的人抓住浮木」。
B5「X 意」泛滥：情绪用动作和话交代，不用「笑意／怒意／寒意」这类名词标签。替换方向：「怒意涌上」→「他把碗往桌上一顿」。
B6 对比句式：一次对比说清一件事即可；「不是 A 而是 B」一章不重复用。替换方向：直接给结论，去掉前半句铺垫。
B7「却」字转折：转折靠事件本身，不靠「却」字提示。替换方向：两句并置，让读者自己读出反差。反例：「嘴上没说什么，眼底却…」。
B8 短句三连击：短句只在斩钉截铁处用；连续三句同长度短句要合并或改写。替换方向：三连短句 → 一句长句 + 一个短句收。
B9 动作流水账：动作按人的体感顺序写：先感到、再反应、后评价；不按说明书逐条交代。替换方向：「开门、进屋、关门、坐下」→「把自己扔到沙发上」。
B10 告知式心理：心理靠动作和对白显出来；不写「他感到／他不知道的是／后来他才明白」。替换方向：删掉解释句，补一个可观察的动作。反例：「连他自己都没察觉到」。
B11 章末升华：章末落在事上，不落在感悟、哲理或预告上。替换方向：用最后一个动作或一句对白收。
B12 景物同步：景物按自身逻辑走，不随人物情绪变化（情绪一变天就变，是最典型的假）。替换方向：景物提前出现或与情绪错位。
B13 对白标签：对白优先无标签；要标签就用动作代替「他冷冷地说」。替换方向：「他冷冷地说」→「他把杯子推远」。
B14 三段式排比：三项并列一章最多一处；能两项说清就不用三项。替换方向：三项 → 两项，或把第三项拆成下一句。反例：非语料·改写说明——「又…又…又…」式三连修饰（调研件里只有类型标签「三连形容词」，未给真句）。
B15 半句套式／弱化副词：一句话说完整；不用「声音不大却带着…」「几乎就要」「不知为何」这类半截套式。替换方向：「声音不大却带着火气」→「他压着火气」。反例：「很轻，很淡，但确实存在」。
`

export const AI_SLOP_RULES_BLOCK_EN = `[AI-slop hard rules]
The fifteen rules below are hard rules for drafting prose. Each rule is followed by a replacement direction; where an example is given, that phrasing has already appeared in this book and marks that rule as failed.

B1 Organ carousel: when writing emotion, first write what the character is doing at that moment; keep at most one organ reaction and make it happen with the action. Direction: replace a facial close-up with "a hand action plus one result". Example: "his gaze darkened", "his knuckles went white".
B2 Body-part rotation: within one chapter do not rotate through eyes, fingertips, spine, throat, stomach in turn; a repeated body part means the wording must change. Direction: give each emotion one body part only and leave the rest to action and dialogue.
B3 Vague quantifiers and placeholders: quantifiers must land on a concrete object; if a thing cannot be named, say what it is, and if that cannot be said, do not write it. Direction: "a thread of chill" -> "that chill on the back of his neck". Example: "something inside him shattered".
B4 Stock metaphors: compare only with what is visible in the scene; ready-made metaphor sets (an invisible hand, a drowning man's driftwood, a string stretched to breaking) are out. Direction: borrow a comparison from an object that already appears in this chapter. Example: "like a drowning man clutching driftwood".
B5 "X-intent" overload: carry emotion in action and speech, not in noun labels such as "amusement / anger / chill". Direction: "anger surged" -> "he slammed the bowl down on the table".
B6 Contrastive sentences: one contrast should settle one point; do not repeat "not A but B" within a chapter. Direction: state the conclusion directly and drop the setup half.
B7 The "yet" hinge: let events carry the turn, not the word "yet". Direction: place two sentences side by side and let the reader read the contrast. Example: "he said nothing, yet his eyes...".
B8 Three short sentences in a row: short sentences are for the hard, decisive beat; three consecutive short sentences of equal length must be merged or rewritten. Direction: three short sentences -> one long sentence closed by one short one.
B9 Action ledger: write actions in the order a body feels them - feel first, then react, then judge; do not narrate them like a manual. Direction: "opened the door, entered, closed it, sat down" -> "threw himself onto the sofa".
B10 Announced inner life: let psychology show through action and dialogue; do not write "he felt / what he did not know was / only later did he understand". Direction: delete the explanation and add one observable action. Example: "he did not even notice it himself".
B11 Chapter-end uplift: end on the event, not on insight, philosophy, or a preview. Direction: close on a last action or a line of dialogue.
B12 Scenery on cue: scenery follows its own logic and does not change with the character's mood (mood shifts and the weather shifts with it is the most obvious fake). Direction: bring the scenery in early, or set it against the mood.
B13 Dialogue tags: prefer no tag; when a tag is needed, use an action instead of "he said coldly". Direction: "he said coldly" -> "he pushed the cup away".
B14 Three-part parallelism: at most one three-item list per chapter; if two items make the point, do not use three. Direction: three items -> two, or move the third into the next sentence. Example: non-corpus, paraphrase only - the "X, and Y, and Z" triple modifier.
B15 Half-sentence formulas and softeners: finish the sentence; avoid half-built formulas such as "his voice was not loud but...", "almost about to", "for some reason". Direction: "his voice was not loud but carried anger" -> "he held his temper down". Example: "faint, light, but definitely there".
`
