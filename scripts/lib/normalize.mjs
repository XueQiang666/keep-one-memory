// normalize.mjs — 检索用的文本归一化（纯函数，零依赖）
// 只用于「匹配与打分」：行号、片段、路径一律用原文，避免输出被改写（卡 O3-01）。
// 首版不做繁简转换：需要字典表，收益未证；由漏检账本观察后再议。

export function normalize(text) {
  return String(text ?? '')
    // NFKC：全角字母数字/句点/空格、康熙部首等兼容字符 → 常规形
    .normalize('NFKC')
    .toLowerCase()
    // 只折叠「行内」空白（空格/制表/全角空格），保留换行：
    // 折叠换行会让短语命中跨行成立，等于改变匹配集合（组 14 的 Top3 断言就是这条边界）
    .replace(/[^\S\r\n]+/g, ' ')
    .trim();
}
