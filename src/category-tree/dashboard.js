/* The dashboard receives only read-only CRM pages through the extension worker. */
export function createCategoryTree() {
  const fields = [['service','Сервис'],['product','Продукт'],['category','Категория'],['theme','Тема'],['queue','Очередь'],['analytics1','Признак 1 уровня'],['analytics2','Признак 2 уровня'],['analytics3','Признак 3 уровня'],['branch','Направление'],['channel','Канал'],['priority','Приоритет']];
  const state = {groups:['service','product','category','theme'], columns:fields.map(([key])=>key), concat:new Set(), settingsOpen:false, rows:[], loading:false, loaded:false, error:'', progress:'', query:'', collapsed:new Set(), limit:500, run:0};
  let container;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const value = (x, missing = 'Не указано') => x == null || x === '' ? missing : String(x);
  const translations = {
  "products": {
    "AGENTS": "Агенты",
    "ANTI_FRAUD": "Антифрод",
    "CARD": "Карта",
    "CASH_CREDIT": "Кредит наличными",
    "CASH_MANAGEMENT": "РКО (расчётно-кассовое обслуживание)",
    "COLLECTION": "Взыскания",
    "CREDIT_CARD": "Кредитная карта",
    "CREDIT_FRAUD": "Кредитный фрод",
    "FACTORING": "Факторинг",
    "INSTALLMENT": "рассрочка",
    "INSTALLMENT_FRAUD": "Фрод рассрочка",
    "INSURANCE": "Страхование",
    "INVEST": "инвест",
    "LOAD_TEST": "Нагрузочное тестирование",
    "OZON_PARTS": "Оплата частями",
    "PM_TASKS": "Задачи для ПМ",
    "PRODUCT_3_V_1_KASSA": "Касса 3 в 1",
    "PRODUCT_ACQUIRING": "Эквайринг",
    "PRODUCT_ALL_PURPOSE_LOAN": "Кредит на любые цели",
    "PRODUCT_AUTOLOAN": "Автокредит",
    "PRODUCT_AUTOLOAN_B2B": "Автокредит B2B",
    "PRODUCT_AVAILABLE_CAPITAL": "Доступный капитал",
    "PRODUCT_B2B_CREDIT_HOLIDAY": "Кредитные каникулы B2B",
    "PRODUCT_B2B_VCL": "Рамочный ВКЛ",
    "PRODUCT_BUSINESS_CARD": "Бизнес-карта",
    "PRODUCT_BUSINESS_DEFERRAL": "Отсрочка для бизнеса",
    "PRODUCT_COMMERCIAL_MORTGAGE": "Бизнес-ипотека",
    "PRODUCT_CREDIT_ANALYSIS": "Кредитный анализ",
    "PRODUCT_CREDIT_B2B": "Кредиты B2B",
    "PRODUCT_CRM_CLASSIC_FACTORING": "Классический факторинг",
    "PRODUCT_DAILY_INTEREST_ACCOUNT_B2C": "Счёт с ежедневным доходом ФЛ",
    "PRODUCT_DAILY_PAYOUTS_ACCOUNT": "Счёт ежедневных выплат ЮЛ",
    "PRODUCT_DEPOSITS": "Депозиты",
    "PRODUCT_DFA_B2B": "ЦФА B2B",
    "PRODUCT_DFA_B2C": "ЦФА B2C",
    "PRODUCT_DIGITAL_RUBLE": "Цифровой Рубль",
    "PRODUCT_DISPUTES": "Диспуты",
    "PRODUCT_EARLY_PAYOUTS": "Ранние выплаты",
    "PRODUCT_EARLY_PAYOUTS_SELLERS": "Ранние выплаты для селлеров",
    "PRODUCT_GGV_LOAN": "ГГВ",
    "PRODUCT_INTERNAL_REQUEST": "Внутренний запрос",
    "PRODUCT_INTERNET_ACQUIRING": "Интернет-эквайринг",
    "PRODUCT_MONEY_FOR_PURCHASE": "Деньги за Закупку",
    "PRODUCT_NEW_INSTALLMENT": "Карта Рассрочки",
    "PRODUCT_OTHER": "Другое",
    "PRODUCT_OZON_INVEST_B2C": "Ozon инвестиции",
    "PRODUCT_PREPARE_CREDIT_DOCUMENTATION": "Подготовка КОД",
    "PRODUCT_PRE_SALE_FINANCING": "Деньги до продаж",
    "PRODUCT_PVZ_LOAN": "Деньги владельцам ПВЗ",
    "PRODUCT_RETAIL_ACQUIRING": "Торговый эквайринг",
    "PRODUCT_REVOLVING_CREDIT_LINE": "ВКЛ",
    "PRODUCT_SAVINGS": "Накопления",
    "PRODUCT_SELLERS_LOYALTYPROGRAM": "Программа лояльности (селлеры)",
    "PRODUCT_SELLER_ANALYTICS": "Аналитика селлера",
    "PRODUCT_TERM_DEPOSIT": "Вклады",
    "PRODUCT_ULTRA": "Ультра",
    "PRODUCT_WORKING_CAPITAL_LOAN": "Кредит на рост оборотов",
    "SED": "СЭД",
    "TRANSACTION_FRAUD": "Транзакционный фрод"
  },
  "branches": {
    "ACCESS_RESTORATION_SECOND_SUPPORT_LINE": "2ЛП: Восстановление доступа",
    "ACCOUNTING": "Бухгалтерский учет",
    "ACCOUNTING_B2C": "Бухгалтерия B2C",
    "ACCOUNTING_SERVICE": "Сервис бухгалтерия",
    "ACQUIRING_ONBOARDING": "Онбординг эквайринга",
    "ACQUIRING_SUPPORT": "Поддержка эквайринга",
    "ANTIFRAUD": "Антифрод",
    "ANTIFRAUD_ACQ": "Антифрод эквайринг",
    "ANTIFRAUD_CRM": "Антифрод срм",
    "ANTIFRAUD_MIDDLE": "Антифрод Мидл",
    "ANTIFRAUD_PRIORITY": "Антифрод - Приоритетные",
    "ANTIFRAUD_RISK": "Антифрод риски",
    "ANTIFRAUD_RISK_MONITORING": "Антифрод риск мониторинг",
    "APVZ_QC": "Контроль качества: АПВЗ",
    "ATM_CASH_COLLECTOR_SUPPORT": "Банкоматы: поддержка инкассаторов",
    "ATM_LOGISTICS": "Банкоматы: поддержка логистов",
    "ATM_SERVICE_SUPPORT": "Банкоматы: поддержка сервисных служб",
    "BACKOFFICE_LEAD": "Руководители Бэкофиса",
    "BKI_ANALYSTS": "Аналитики БКИ",
    "BKI_SUPPORT": "Поддержка БКИ",
    "CBR_REQUEST": "Запрос Банка России",
    "COLLECTION": "Взыскание",
    "COLLECTION_HIGH_SEGMENT": "Взыскания ДВ - крупный сегмент",
    "COLLECTION_NORMAL_SEGMENT": "Взыскания ДВ - стандартный сегмент",
    "COLLECTION_SDSP": "Взыскания ДСП",
    "COMPLIANT_LINE": "Линия жалоб",
    "CREDIT_OPERATIONS": "Кредитные операци",
    "CURRENCY_CONTROL": "Валютный контроль",
    "DEPARTMENT_CORRESPONDENT_RELATIONS": "УКО",
    "DISPUTES": "Диспуты",
    "DISPUTES_THIRD_SUPPORT_LINE": "3ЛП: Диспуты",
    "DISPUTE_INITIATION_SECOND_SUPPORT_LINE": "2ЛП: Заведение диспута",
    "DUTY_OFFICERS": "Дежурные",
    "EFIN_QC": "Контроль качества: ЕФИН",
    "EXPERTS": "Эксперты",
    "EXPERTS_ULTRA": "Ultra: Эксперты",
    "FINANCIAL_MONITORING_SECOND_SUPPORT_LINE": "2ЛП: Финансовый мониторинг",
    "FINDOSTAVKA_QC": "Контроль качества: Финдоставка",
    "FINMON": "Финансовый мониторинг",
    "FINMON_PRIORITY": "Финмон Приоритетные",
    "FIRST_LINE": "Первая линия",
    "FM_EXPERTS_SECOND_SUPPORT_LINE": "2ЛП: ФМ эксперты",
    "FM_GUARD_SECOND_SUPPORT_LINE": "2ЛП: ФМ Гард",
    "FM_SUPPORT": "Финмон поддержка",
    "GOV_INTEGRATIONS": "Гос. интеграции",
    "GOV_REQUEST": "Гос. запрос",
    "ICS": "СВК",
    "IDENTIFICATION": "Идентификация",
    "INSURANCE": "Страхование",
    "INTERNAL_DOCUMENT_MANAGEMENT": "Внутренний документооборот",
    "INTERNAL_REQUEST": "Внутренний запрос",
    "KYC_AND_TRANSCONTROL": "KYC и транзакционный контроль",
    "LAWYER_BANK_B2B": "Юр. департамент Банк B2B",
    "LAWYER_BANK_CREDIT_B2C": "ЮД: B2C Кредит",
    "LAWYER_BANK_MKK_B2B": "ЮД: МКК B2B",
    "LAWYER_COURT": "ЮД: Судебные дела",
    "LAWYER_MARKETPLACE_OZON": "ЮД: Персональные данные",
    "LEGAL_DEPARTMENT": "Юридический департамент",
    "LOAD_TEST": "Нагрузочное тестирование",
    "LOGISTICS": "Логистика",
    "MAIL_REQUEST": "Запрос по Почте РФ",
    "MANUAL_PROCESSES_SECOND_SUPPORT_LINE": "2лп: Ручные процессы",
    "OD_B2B": "Опер.деп. B2B",
    "OD_B2B_RESTRICTIONS": "Опердеп B2B (Ограничения)",
    "OD_B2B_SKO": "Опердеп B2B (СКО)",
    "OD_B2C": "Опер.деп. B2C",
    "OD_B2C_RESTRICTIONS": "Опердеп B2C (ограничения)",
    "OD_B2C_SKO": "Опердеп B2C (СКО)",
    "OD_CARD_PAYMENTS": "Опердеп: ОРПК",
    "OD_COURTS": "Опердеп: ИД судов",
    "OFFICE_REQUEST": "Запрос в офисе",
    "OPERATION_COR": "Запросы к ЦБ / корреспонденция",
    "OPERATION_CREDIT": "Управление кредитования",
    "OPERATION_GROUP": "Операционный отдел",
    "OPERATION_OFFICE": "Операционный офис",
    "OPERATION_RKO": "Управление сопровождения юр лиц",
    "OPERATION_RKO_AND_UFL": "РКО и UFL",
    "OPERATION_UFL": "Управление физ. лиц",
    "OUTGOING_CONVERSATION": "Исходящее обращение",
    "PRODUCT_MANAGER": "Менеджер продукта",
    "QUALIFIED_INVESTOR": "Квалифицированный инвестор",
    "QUALITY_CONTROL": "Контроль качества",
    "REOPENING": "Отдел восстановления доступов",
    "RISKS_B2B_CREDIT": "Риски: B2B Кредиты",
    "RISKS_B2C_CREDIT": "Риски: B2C Кредиты",
    "SALES": "Продажи",
    "SANCTIONS_COMPLIANCE": "Санкционный комплаенс",
    "SECOND_LINE": "Вторая линия",
    "SECURITY_SERVICE": "Служба безопасности",
    "SED": "Сэд - СЭД",
    "TARS_QC": "Контроль качества: ТАРС",
    "TEAM_LEAD": "Руководитель группы",
    "TECH_SUPPORT": "Тех. поддержка",
    "TREASURY": "Казначейство",
    "UPL_UNDERWRITING": "Андеррайтинг для кредита наличными",
    "VERIFICATION": "Верификаторы / постконтроль",
    "VERIFICATION_CHANGE_PD": "Верификация - Изменение ПД"
  },
  "channels": {
    "AUTO": "Авто",
    "BANK_ALERT": "Внутренний алерт банка",
    "CB": "ЛК ЦБ",
    "CHANNEL_INTERNAL_REQUEST": "Внутренний запрос",
    "CHAT": "Чат",
    "COURT": "Суд",
    "CRM": "CRM",
    "EDO": "ЭДО Диадок",
    "EMAIL": "Email",
    "EZP": "ЭЗП",
    "FTS": "ФТС",
    "INVEST_CHAT": "Инвест",
    "KONTUR_EXTERN": "Контурн.Экстерн",
    "LK_GOSUSLUGI": "ЛК Госуслуги",
    "LK_NOTARIATE": "ЛК Нотариата",
    "LK_SFU": "ЛК СФУ",
    "MESSENGER": "Мессенджер",
    "OFFICE": "Офис",
    "OFFLINE_APPEAL": "Оффлайн обращение",
    "PHONE_CALL": "Звонки",
    "POST_MAIL": "Почта РФ",
    "SCAN_CENTER": "Скан-центр",
    "SMEV": "СМЭВ",
    "SOCIAL_NETWORKS": "Соц. сети",
    "VIDEOCALL": "Видеозвонок"
  }
};
  const translate = (dictionary, input) => Object.prototype.hasOwnProperty.call(dictionary, input) ? dictionary[input] : value(input);
  function merge(categories, queues) {
    const byId = new Map(categories.map(c => [String(c.id), c]));
    const linked = new Map();
    for (const q of queues) {
      const id = String(q.alertType?.alertTypeId ?? '');
      if (!linked.has(id)) linked.set(id, []);
      linked.get(id).push(q);
    }
    const rows = [];
    function append(c, q) {
      const themes = c?.themes?.length ? c.themes : [null];
      for (const theme of themes) rows.push({service:value(c?.service), product:translate(translations.products,c?.product), category:value(c?.alertName ?? q?.alertType?.alertName,'Категория не найдена'), theme:value(theme?.name,'Без темы'), queue:value(q?.name,'Без очереди'), analytics1:value(q?.supportAnalytics1), analytics2:value(q?.supportAnalytics2), analytics3:value(q?.supportAnalytics3), branch:translate(translations.branches,q?.branch), channel:translate(translations.channels,q?.channel), priority:value(q?.priority)});
    }
    for (const c of categories) {
      const qs = linked.get(String(c.id)) || [];
      if (!qs.length) append(c, null); else qs.forEach(q => append(c,q));
    }
    for (const q of queues) if (!byId.has(String(q.alertType?.alertTypeId ?? ''))) append(null,q);
    return rows;
  }
  function aggregate(rows, columns, concat) {
    const separate=columns.filter(key=>!concat.has(key));
    const grouped=new Map();
    for (const row of rows) {
      const id=JSON.stringify(separate.map(key=>row[key]));
      if (!grouped.has(id)) grouped.set(id,{...row, values:Object.fromEntries(columns.filter(key=>concat.has(key)).map(key=>[key,new Set()]))});
      const item=grouped.get(id);
      for (const key of columns) if (concat.has(key)) item.values[key].add(row[key]);
    }
    return [...grouped.values()].map(item=>{for(const key of columns)if(concat.has(key))item[key]=[...item.values[key]].sort((a,b)=>a.localeCompare(b,'ru')).join(', ');delete item.values;return item;});
  }
  function request(kind,page) {
    return new Promise((resolve,reject) => {
      try { chrome.runtime.sendMessage({type:'fcrm-category-tree-page',kind,page}, result => {
        if (chrome.runtime.lastError) return reject(new Error('Расширение не отвечает. Обновите страницу Jira.'));
        if (!result?.ok) return reject(new Error(result?.error || 'Не удалось получить данные CRM.'));
        resolve(result.data);
      }); } catch (_) { reject(new Error('Не удалось связаться с расширением.')); }
    });
  }
  async function load() {
    const run = ++state.run; state.loading=true; state.error=''; state.progress='Подключение к CRM…'; draw();
    try {
      let done=0, total=0;
      async function dataset(kind) {
        const first=await request(kind,1); const pages=Number(first.pageInfo?.totalPages);
        if (!Array.isArray(first.items) || !Number.isInteger(pages) || pages < 0 || pages > 10000) throw new Error('CRM вернула неожиданный формат списка.');
        total+=Math.max(1,pages); done++; state.progress=`Загружено страниц: ${done} из ${total} (расчёт уточняется)`; if (run===state.run) draw();
        const result = new Array(Math.max(1,pages)); result[0]=first.items; let next=2;
        async function worker() { while (next<=pages) { const page=next++; const data=await request(kind,page); if (!Array.isArray(data.items)) throw new Error('CRM вернула неполную страницу.'); result[page-1]=data.items; done++; if(run===state.run){state.progress=`Загружено страниц: ${done} из ${total} (расчёт уточняется)`;draw();} } }
        await Promise.all(Array.from({length:3},worker)); return result.flat();
      }
      const [categories,queues]=await Promise.all([dataset('categories'),dataset('queues')]);
      if(run!==state.run)return;
      state.rows=merge(categories,queues); state.loaded=true; state.counts={categories:categories.length,queues:queues.length}; state.limit=500;
    } catch(e) { if(run===state.run){state.error=e instanceof Error ? e.message : 'Ошибка загрузки данных CRM.'; state.loaded=false;state.rows=[];} }
    finally {if(run===state.run){state.loading=false;draw();}}
  }
  function draw() {
    if (!container || !container.isConnected) return;
    const sidebarScroll = container.querySelector('.ct-sidebar-body')?.scrollTop || 0;
    const tableScroll = container.querySelector('.ct-scroll');
    const previousTableScroll = tableScroll ? [tableScroll.scrollTop,tableScroll.scrollLeft] : null;
    const focus = container.querySelector('[data-ct-search]') === document.activeElement;
    const caret = focus ? container.querySelector('[data-ct-search]').selectionStart : null;
    const query=state.query.trim().toLocaleLowerCase('ru');
    const rows=query ? state.rows.filter(r=>fields.some(([key])=>r[key].toLocaleLowerCase('ru').includes(query))) : state.rows;
    const opts = fields.map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
    const groups = state.groups.map((key,i)=>`<span class="ct-group"><span class="ct-group-number">${i+1}</span><select data-ct-group="${i}" aria-label="Уровень группировки ${i+1}">${opts.replace(`value="${key}"`,`value="${key}" selected`)}</select><button class="ct-level-action" data-ct-level-collapse="${i}" title="Свернуть все группы уровня ${i+1}" aria-label="Свернуть все группы уровня ${i+1}">▸</button><button class="ct-level-action" data-ct-level-expand="${i}" title="Развернуть все группы уровня ${i+1}" aria-label="Развернуть все группы уровня ${i+1}">▾</button><button data-ct-remove="${i}" title="Убрать уровень" aria-label="Убрать уровень">×</button></span>`).join('');
    const visibleFields=fields.filter(([key])=>state.columns.includes(key));
    const columnSettings=fields.map(([key,label])=>`<div class="ct-column-row"><label class="ct-column-label"><input type="checkbox" data-ct-column="${key}" ${state.columns.includes(key)?'checked':''} ${state.columns.length===1&&state.columns.includes(key)?'disabled':''}> ${label}</label><select class="ct-column-mode" data-ct-aggregation="${key}" aria-label="Отображение: ${label}" ${state.columns.includes(key)?'':'disabled'}><option value="separate" ${state.concat.has(key)?'':'selected'}>Каждое значение отдельно</option><option value="concat" ${state.concat.has(key)?'selected':''}>Список через запятую</option></select></div>`).join('');
    let body='', shown=0;
    const keys = state.groups;
    const walk=(items,depth,path)=> {
      if (shown>=state.limit) return;
      if(depth===keys.length) {
        for (const row of aggregate(items,state.columns,state.concat)) { if(shown>=state.limit)break; shown++; body+=`<tr>${visibleFields.map(([key])=>`<td>${esc(row[key])}</td>`).join('')}</tr>`; } return;
      }
      const map=new Map(); for(const row of items){const k=row[keys[depth]];if(!map.has(k))map.set(k,[]);map.get(k).push(row);}
      for(const [name,subset] of [...map].sort((a,b)=>a[0].localeCompare(b[0],'ru'))) {
        if(shown>=state.limit)break; const id=JSON.stringify([...path,name]); const closed=state.collapsed.has(id); shown++;
        body+=`<tr class="ct-heading"><td colspan="${visibleFields.length}"><button data-ct-toggle="${esc(id)}" aria-expanded="${!closed}" style="padding-left:${depth*18+8}px">${closed?'▸':'▾'} ${esc(name)} <small>(${subset.length})</small></button></td></tr>`;
        if(!closed)walk(subset,depth+1,[...path,name]);
      }
    };
    if(state.loaded)walk(rows,0,[]);
    container.innerHTML=`<section class="ct-panel"><header class="ct-header"><div class="ct-header-title"><span class="ct-eyebrow">CRM · СПРАВОЧНИКИ</span><h2>Категорийное дерево</h2><p>Категории, темы и очереди в одной таблице</p></div><button class="ct-primary" data-ct-load ${state.loading?'disabled':''}>${state.loading?'Загрузка…':state.loaded?'Обновить данные':'Загрузить из CRM'}</button></header>
      ${state.loading?`<p role="status">${esc(state.progress)}</p>`:''}${state.error?`<p class="ct-error" role="alert">${esc(state.error)}</p>`:''}
      ${state.loaded?`<div class="ct-toolbar"><label class="ct-search"><span>Поиск по таблице</span><input data-ct-search value="${esc(state.query)}" placeholder="Название, признак, очередь…"></label><button class="ct-settings-button" data-ct-settings aria-expanded="${state.settingsOpen}" aria-controls="ct-sidebar">⚙ &nbsp; Настройки таблицы <span class="ct-settings-count">${visibleFields.length}</span></button></div>${state.settingsOpen?`<div class="ct-sidebar-layer"><button class="ct-sidebar-backdrop" data-ct-settings-close aria-label="Закрыть настройки"></button><aside class="ct-sidebar" id="ct-sidebar" aria-label="Настройки таблицы"><div class="ct-sidebar-header"><div><strong>Настройки таблицы</strong><span>Группировка и отображение столбцов</span></div><button data-ct-settings-close aria-label="Закрыть настройки">×</button></div><div class="ct-sidebar-body"><section class="ct-grouping"><div class="ct-section-title"><div><strong>Группировка</strong><span>Порядок уровней сверху вниз</span></div><div class="ct-expand-actions"><button data-ct-expand>Развернуть всё</button><button data-ct-collapse>Свернуть всё</button></div></div><div class="ct-group-list">${groups} ${keys.length<fields.length?'<button class="ct-add" data-ct-add>+ Добавить уровень</button>':''}</div></section><section class="ct-column-settings"><div class="ct-settings-heading"><strong>Столбцы таблицы</strong><span>Выберите поля и способ отображения значений</span></div><div class="ct-column-grid">${columnSettings}</div><p class="ct-hint">Значения объединяются внутри групп. Для списка тем уберите «Тема» из группировки.</p></section></div></aside></div>`:''}<div class="ct-table-heading"><div><strong>Результат</strong><span class="ct-meta">${state.counts.categories} категорий · ${state.counts.queues} очередей · ${rows.length} исходных строк</span></div><span class="ct-table-note">Прокрутите таблицу вправо, чтобы увидеть все столбцы</span></div><div class="ct-scroll"><table><thead><tr>${visibleFields.map(([,label])=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${visibleFields.length}">Ничего не найдено</td></tr>`}</tbody></table></div>${shown>=state.limit?'<button data-ct-more>Показать ещё</button>':''}`:'<div class="ct-empty"><strong>Данные ещё не загружены</strong><p>Загрузите справочники CRM, чтобы настроить таблицу.</p></div>'}</section>`;
    const nextSidebar=container.querySelector('.ct-sidebar-body'); if(nextSidebar)nextSidebar.scrollTop=sidebarScroll;
    if(previousTableScroll){const table=container.querySelector('.ct-scroll');if(table){table.scrollTop=previousTableScroll[0];table.scrollLeft=previousTableScroll[1];}}
    if(focus){const input=container.querySelector('[data-ct-search]');input.focus();if(caret!==null)input.setSelectionRange(caret,caret);}
  }
  function mount(el) {
    container=el; draw();
    el.addEventListener('click', e=>{
      const target=e.target.closest('button'); if(!target)return;
      if(target.hasAttribute('data-ct-load'))load();
      if(target.hasAttribute('data-ct-settings')){state.settingsOpen=!state.settingsOpen;draw();}
      if(target.hasAttribute('data-ct-settings-close')){state.settingsOpen=false;draw();container.querySelector('[data-ct-settings]')?.focus();}
      if(target.hasAttribute('data-ct-add')){const key=fields.find(([k])=>!state.groups.includes(k))?.[0];if(key)state.groups.push(key);state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-remove')){state.groups.splice(Number(target.dataset.ctRemove),1);state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-toggle')){const id=target.dataset.ctToggle;state.collapsed.has(id)?state.collapsed.delete(id):state.collapsed.add(id);draw();}
      if(target.hasAttribute('data-ct-level-collapse') || target.hasAttribute('data-ct-level-expand')){
        const expand=target.hasAttribute('data-ct-level-expand');
        const depth=Number(expand?target.dataset.ctLevelExpand:target.dataset.ctLevelCollapse);
        for(const row of state.rows){
          const path=state.groups.slice(0,depth+1).map(key=>row[key]);
          if(expand){for(let i=1;i<=path.length;i++)state.collapsed.delete(JSON.stringify(path.slice(0,i)));}
          else state.collapsed.add(JSON.stringify(path));
        }
        draw();
      }
      if(target.hasAttribute('data-ct-expand')){state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-collapse')){state.collapsed=new Set(state.rows.map(r=>JSON.stringify([r[state.groups[0]]])));draw();}
      if(target.hasAttribute('data-ct-more')){state.limit+=500;draw();}
    });
    el.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.settingsOpen){e.stopPropagation();state.settingsOpen=false;draw();container.querySelector('[data-ct-settings]')?.focus();}});
    el.addEventListener('change',e=>{if(e.target.matches('[data-ct-column]')){const key=e.target.dataset.ctColumn;if(e.target.checked){state.columns=fields.map(([name])=>name).filter(name=>name===key||state.columns.includes(name));}else if(state.columns.length>1){state.columns=state.columns.filter(name=>name!==key);}state.limit=500;draw();return;} if(e.target.matches('[data-ct-aggregation]')){const key=e.target.dataset.ctAggregation;e.target.value==='concat'?state.concat.add(key):state.concat.delete(key);state.limit=500;draw();return;} if(e.target.matches('[data-ct-group]')){const index=Number(e.target.dataset.ctGroup), old=state.groups[index], selected=e.target.value, other=state.groups.indexOf(selected);state.groups[index]=selected;if(other>=0&&other!==index)state.groups[other]=old;state.collapsed.clear();draw();}});
    el.addEventListener('input',e=>{if(e.target.matches('[data-ct-search]')){state.query=e.target.value;state.limit=500;draw();}});
  }
  return {mount, merge, aggregate};
}
