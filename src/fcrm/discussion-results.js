// Some answers encode JSON delimiters immediately after a hyperlink. A plain
// JSON.parse can then swallow the title, channel or evidence date into the URL.
function restoreDiscussionFields(item) {
  const merged = value => typeof value==='string' && /^https:\/\/chatzone\.o3t?\.ru\/[^\s"<>]+?&(?:quot|#0*34|#x0*22);\s*,/i.test(value);
  if (!merged(item?.url) && !merged(item?.channelUrl) &&
      !(Array.isArray(item?.evidence) && item.evidence.some(x=>merged(x?.url)))) return item;
  const input = JSON.stringify(item);
  const repaired = input.replace(/"(?:[^"\\]|\\[\s\S])*"/g, token =>
    merged(token.slice(1,-1)) ? token.replace(discussionQuoteEntity,'"') : token);
  try {
    const value = JSON.parse(repaired);
    if (value.id===item.id) return value;
  } catch { /* Leave invalid links to the normal validation path. */ }
  return item;
}

function parseDiscussionResult(raw, context) {
  const result = discussionPayload(raw);
  const errors = new Set(Array.isArray(result.errors) ? result.errors.filter(code=>
    ['tool_unavailable','access','period','limit','search_failed'].includes(code)) : []);
  const reasonByCode = {
    period:'Инструмент chatZone не подтвердил период поиска. Измените период или повторите поиск.',
    access:'У инструмента chatZone нет доступа к этой области поиска.',
    tool_unavailable:'Инструмент chatZone недоступен в DeepSeek. Проверьте его подключение и повторите поиск.',
    search_failed:'Инструмент chatZone сообщил об ошибке поиска. Повторите поиск.',
    limit:'Инструмент chatZone достиг лимита поиска. Сократите период или повторите позже.'
  };
  const reason = [...errors].map(code=>reasonByCode[code]).join(' ');
  const failReason = reason || 'Инструмент chatZone не подтвердил выполнение поиска. Повторите поиск.';
  if (result.coverage === 'unavailable') return {ok:true,state:'unavailable',items:[],reason:failReason};

  // The ticket sidebar can show extra leads, but only in-scope evidence
  // may support an answer or enter the automatic draft workflow.
  const scoped = context.scope.kind === 'channel';
  const requested = scoped && discussionUrl(context.scope.channelUrl,discussionChannel);
  const extra = new Map();
  const seen = new Set();
  const items = [];
  const excluded = new Set(context.excludeThreadUrls);
  const since = Date.parse(context.since), until = Date.parse(context.until);
  let rejected = result.items.length > (scoped ? 24 : 6);
  let outsidePeriod = false;
  let latestOlderMessage = -Infinity;
  for (const rawItem of result.items.slice(0,24)) {
    const item = restoreDiscussionFields(rawItem);

    const root = discussionUrl(item?.url,discussionPost);
    const channel = discussionUrl(item?.channelUrl,discussionChannel);
    const summary = discussionText(item?.summary,scoped ? 2000 : 480);
    const reason = discussionText(item?.reason,scoped ? 1600 : 450);
    const matchType = item?.matchType;
    if (!root || !channel || channel.origin !== root.origin || channel.team !== root.team ||
        root.origin !== context.scope.origin || (scoped && requested?.team !== root.team) ||
        root.id !== item.id || excluded.has(root.url) || !summary || !reason ||
        !['same_problem','related'].includes(matchType)) {
      rejected = true; continue;
    }
    if (seen.has(root.id)) continue;
    const differentChannel = scoped && channel.url !== requested.url;
    const proofs = Array.isArray(item.evidence) ? item.evidence : [];
    if (!scoped && (!proofs.length || proofs.length > 5)) { rejected = true; continue; }
    const evidence = [], older = [];
    for (const message of proofs.slice(0,5)) {
      const post = discussionUrl(message?.url,discussionPost);
      const date = typeof message?.date === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(message.date) ? Date.parse(message.date) : NaN;
      const utcDate = Number.isFinite(date) ? new Date(date).toISOString() : '';
      const verifiedDate = utcDate && utcDate.slice(0,19) === message.date.slice(0,19);
      if (!post || post.id !== message.id || post.origin !== root.origin || post.team !== root.team ||
          !verifiedDate || excluded.has(post.url) || evidence.some(proof=>proof.id===post.id)) continue;
      if (date < since || date > until) {
        outsidePeriod = true;
        if (date < since) {
          latestOlderMessage = Math.max(latestOlderMessage,date);
          older.push({id:post.id,url:post.url,date:utcDate});
        }
        continue;
      }
      evidence.push({id:post.id,url:post.url,date:utcDate});
    }
    if (evidence.length !== proofs.length) rejected = true;
    const details = {id:root.id,url:root.url,title:discussionText(item.title,200) || 'Обсуждение в chatZone',
      channel:scoped ? channel.id : discussionText(item.channel,120) || channel.id,
      summary,reason,confidence:['high','medium','low'].includes(item.confidence)?item.confidence:null,matchType};
    if (!scoped && !evidence.length && older.length) {
      older.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
      extra.set(root.id,{...details,date:older[0].date,evidence:older});
      continue;
    }
    if (scoped && (differentChannel || !evidence.length)) {
      const flags = [];
      if (differentChannel) flags.push('Другой канал');
      if (!evidence.length) flags.push(older.length ? 'Старше 30 дней' : 'Нет сообщения с подтверждённой датой');
      const available = evidence.length ? evidence : older;
      const prior = extra.get(root.id);
      if (!prior || (!prior.date && available.length))
        extra.set(root.id,{...details,flags,evidence:available,date:available[0]?.date || null});
      continue;
    }
    if (!evidence.length) continue;
    if (!scoped && items.length>=6)continue;
    seen.add(root.id);
    extra.delete(root.id);
    items.push({...details,date:evidence[0].date,evidence});
  }
  const additional = Array.from(extra.values());
  const empty = !items.length && !additional.length;
  const rejectedReason = outsidePeriod ? 'Часть сообщений не попала в выбранный период или не прошла проверку.' :
    'Часть обсуждений или сообщений не удалось подтвердить.';
  const nextHours = context.scope.kind === 'accessible' && discussionPeriods.find(hours =>
      latestOlderMessage > until - hours * 3600000);
  if (empty && result.items.length) {
    return {ok:true,state:'unavailable',items:[],reason:outsidePeriod ?
      'DeepSeek вернул сообщения за пределами выбранного периода.' :
      'DeepSeek вернул обсуждения без проверяемой ссылки, канала или даты. Повторите поиск.',
      ...(nextHours ? {nextHours} : {})};
  }
  if (empty && [...errors].some(code=>code !== 'limit')) {
    return {ok:true,state:'unavailable',items:[],reason:failReason};
  }
  const partial = result.coverage === 'partial' || errors.size > 0 || rejected;
  const evidenceIds = new Set(items.flatMap(item=>item.evidence.map(proof=>proof.id)));
  const ids = result.answer?.evidenceMessageIds;
  const message = context.refinement && Array.isArray(ids) && ids.length > 0 && ids.length <= 5 &&
    ids.every(id=>evidenceIds.has(id)) ? discussionText(result.answer.text,550) : '';
  return {ok:true,state:partial || additional.length ? 'partial' : 'checked',items,
    ...(scoped ? {additional,received:result.items.length} : additional.length ? {additional,...(nextHours?{nextHours}:{})} : {}),
    ...(message ? {message} : {}), ...(partial ? {reason:reason || (additional.length && result.items.length===items.length+additional.length ? '' : rejectedReason)} : {}) };
}

