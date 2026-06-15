const STORAGE_KEY = "cauliflowerArtAssessment.v1";
const CLOUD_KEY = "cauliflowerArtAssessment.github";
const grades = ["优+", "优", "良", "中", "0"];
const gradeComments = {
  "优+": "像花菜森林里最亮的小作品：构思新鲜，画面完整，色彩和线条都很有活力。",
  "优": "作品完成认真，主题清楚，画面效果好，能看出稳定的观察和表达。",
  "良": "作品基本完成，能表现主题，继续补充细节、构图或色彩会更好。",
  "中": "作品已经有基础呈现，还需要提高完成度，课堂上可以再专注一些。",
  "0": "本次记录为特殊状态，请选择“无作业/不考核”或“未交作业”。"
};

const $ = (id) => document.getElementById(id);
let state = loadState();
let cloud = loadCloudConfig();
let selectedBulkStudents = new Set();
let selectedGrade = "";
let autoSyncTimer = null;
let isCloudBusy = false;

function uid() {
  return globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function defaultState() {
  const classId = uid();
  const studentIds = [uid(), uid(), uid()];
  const assignmentId = uid();
  return {
    currentClassId: classId,
    currentStudentId: studentIds[0],
    currentAssignmentId: assignmentId,
    term: "2026 春季",
    classes: [
      {
        id: classId,
        name: "三年级一班",
        students: [
          { id: studentIds[0], name: "王若溪" },
          { id: studentIds[1], name: "李明轩" },
          { id: studentIds[2], name: "陈一诺" }
        ],
        assignments: [{ id: assignmentId, title: "花菜森林涂色", date: today(), term: "2026 春季" }]
      }
    ],
    evaluations: {},
    behavior: []
  };
}

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || defaultState();
  } catch {
    return defaultState();
  }
}

function loadCloudConfig() {
  try {
    return JSON.parse(localStorage.getItem(CLOUD_KEY)) || {
      token: "",
      repo: "",
      path: "data/art-class.json",
      branch: "main",
      autoSync: false
    };
  } catch {
    return { token: "", repo: "", path: "data/art-class.json", branch: "main", autoSync: false };
  }
}

function saveLocal(message = "已本地保存", shouldAutoSync = true) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  setSaveStatus(message);
  render();
  if (shouldAutoSync) queueAutoSync();
}

function saveCloudConfig() {
  cloud = {
    token: $("githubToken").value.trim(),
    repo: $("githubRepo").value.trim(),
    path: $("githubPath").value.trim() || "data/art-class.json",
    branch: $("githubBranch").value.trim() || "main",
    autoSync: $("autoSyncCloud").checked
  };
  localStorage.setItem(CLOUD_KEY, JSON.stringify(cloud));
  renderCloudConfig();
  setSaveStatus(cloud.autoSync ? "GitHub 配置已保存，自动云同步已开启" : "GitHub 配置已保存");
}

function currentClass() {
  return state.classes.find((item) => item.id === state.currentClassId) || state.classes[0];
}

function currentStudent() {
  const cls = currentClass();
  return cls?.students.find((item) => item.id === state.currentStudentId) || cls?.students[0];
}

function currentAssignment() {
  const cls = currentClass();
  return cls?.assignments.find((item) => item.id === state.currentAssignmentId) || cls?.assignments[0];
}

function evaluationKey(studentId, assignmentId) {
  return `${studentId}:${assignmentId}`;
}

function getEvaluation(studentId = currentStudent()?.id, assignmentId = currentAssignment()?.id) {
  if (!studentId || !assignmentId) return null;
  return state.evaluations[evaluationKey(studentId, assignmentId)] || null;
}

function parseNames(text) {
  return text.split(/[\n,，、\s]+/).map((name) => name.trim()).filter(Boolean);
}

function parseAssignments(text, fallbackDate) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[|｜\t]/).map((part) => part.trim()).filter(Boolean);
      if (/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
        return { title: parts.slice(1).join(" ") || parts[0], date: parts[0] };
      }
      return { title: parts.join(" ") || line, date: fallbackDate };
    });
}

function behaviorTotal(studentId) {
  return state.behavior
    .filter((item) => item.classId === currentClass()?.id && item.studentId === studentId)
    .reduce((sum, item) => sum + Number(item.score), 0);
}

function bindEvents() {
  $("classSelect").addEventListener("change", () => {
    state.currentClassId = $("classSelect").value;
    const cls = currentClass();
    state.currentStudentId = cls?.students[0]?.id || "";
    state.currentAssignmentId = cls?.assignments[0]?.id || "";
    selectedBulkStudents = new Set();
    saveLocal("已切换班级");
  });

  $("studentSelect").addEventListener("change", () => {
    state.currentStudentId = $("studentSelect").value;
    render();
  });

  $("assignmentSelect").addEventListener("change", () => {
    state.currentAssignmentId = $("assignmentSelect").value;
    render();
  });

  $("addClassBtn").addEventListener("click", () => {
    const name = $("newClassName").value.trim();
    if (!name) return;
    const classId = uid();
    state.classes.push({ id: classId, name, students: [], assignments: [] });
    state.currentClassId = classId;
    state.currentStudentId = "";
    state.currentAssignmentId = "";
    $("newClassName").value = "";
    selectedBulkStudents = new Set();
    saveLocal("已新增班级");
  });

  $("importBtn").addEventListener("click", () => {
    const cls = currentClass();
    if (!cls) return;
    const existing = new Set(cls.students.map((student) => student.name));
    parseNames($("rosterText").value).forEach((name) => {
      if (!existing.has(name)) {
        cls.students.push({ id: uid(), name });
        existing.add(name);
      }
    });
    state.currentStudentId ||= cls.students[0]?.id || "";
    $("rosterText").value = "";
    saveLocal("学生名单已导入");
  });

  $("importAssignmentsBtn").addEventListener("click", () => {
    const cls = currentClass();
    if (!cls) return;
    const existing = new Set(cls.assignments.map((assignment) => assignment.title));
    const imported = parseAssignments($("assignmentBankText").value, $("assignmentDate").value || today())
      .filter((assignment) => assignment.title && !existing.has(assignment.title))
      .map((assignment) => ({ id: uid(), title: assignment.title, date: assignment.date, term: state.term }));
    if (!imported.length) return;
    cls.assignments.unshift(...imported);
    state.currentAssignmentId = imported[0].id;
    $("assignmentBankText").value = "";
    saveLocal("课题库已导入");
  });

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab, .page").forEach((item) => item.classList.remove("active"));
      tab.classList.add("active");
      $(tab.dataset.tab).classList.add("active");
    });
  });

  $("zeroStateSelect").addEventListener("change", () => {
    if (selectedGrade === "0") setSaveStatus("已选择 0 状态，记得保存评价");
  });

  $("saveEvaluationBtn").addEventListener("click", saveCurrentEvaluation);
  $("photoInput").addEventListener("change", saveCurrentPhoto);

  $("selectAllStudentsBtn").addEventListener("click", () => {
    const ids = currentClass()?.students.map((student) => student.id) || [];
    selectedBulkStudents = selectedBulkStudents.size === ids.length ? new Set() : new Set(ids);
    renderClassGradeList();
  });

  $("saveBehaviorBtn").addEventListener("click", saveBehavior);
  $("exportCsvBtn").addEventListener("click", exportCsv);
  $("printFeedbackBtn").addEventListener("click", () => window.print());

  $("resetClassBtn").addEventListener("click", () => {
    const cls = currentClass();
    if (!cls || !confirm(`确定清空「${cls.name}」的学生、课题、评价和表现记录吗？`)) return;
    const classId = cls.id;
    cls.students = [];
    cls.assignments = [];
    state.evaluations = Object.fromEntries(Object.entries(state.evaluations).filter(([, value]) => value.classId !== classId));
    state.behavior = state.behavior.filter((item) => item.classId !== classId);
    state.currentStudentId = "";
    state.currentAssignmentId = "";
    selectedBulkStudents = new Set();
    saveLocal("当前班级已清空");
  });

  $("saveCloudConfigBtn").addEventListener("click", saveCloudConfig);
  $("pushCloudBtn").addEventListener("click", () => pushToGitHub(true));
  $("pullCloudBtn").addEventListener("click", pullFromGitHub);
}

function render() {
  ensureCurrentPointers();
  renderSelectors();
  renderCloudConfig();
  renderSelectionStrip();
  renderSingleEvaluation();
  renderBulkGrades();
  renderClassGradeList();
  renderBehavior();
  renderSummary();
  renderFeedback();
  $("assignmentDate").value ||= today();
  $("behaviorDate").value ||= today();
}

function ensureCurrentPointers() {
  if (!state.classes.length) {
    state = defaultState();
  }
  const cls = currentClass() || state.classes[0];
  state.currentClassId = cls.id;
  if (!cls.students.some((student) => student.id === state.currentStudentId)) {
    state.currentStudentId = cls.students[0]?.id || "";
  }
  if (!cls.assignments.some((assignment) => assignment.id === state.currentAssignmentId)) {
    state.currentAssignmentId = cls.assignments[0]?.id || "";
  }
}

function renderSelectors() {
  $("classSelect").innerHTML = state.classes.map((cls) => `<option value="${cls.id}">${escapeHtml(cls.name)}</option>`).join("");
  $("classSelect").value = state.currentClassId;

  const cls = currentClass();
  $("studentSelect").innerHTML = cls.students.length
    ? cls.students.map((student) => `<option value="${student.id}">${escapeHtml(student.name)}</option>`).join("")
    : `<option value="">请先导入学生</option>`;
  $("studentSelect").value = state.currentStudentId;

  $("assignmentSelect").innerHTML = cls.assignments.length
    ? cls.assignments.map((assignment) => `<option value="${assignment.id}">${assignment.date} · ${escapeHtml(assignment.title)}</option>`).join("")
    : `<option value="">请先创建课题</option>`;
  $("assignmentSelect").value = state.currentAssignmentId;
}

function renderCloudConfig() {
  $("githubToken").value = cloud.token || "";
  $("githubRepo").value = cloud.repo || "";
  $("githubPath").value = cloud.path || "data/art-class.json";
  $("githubBranch").value = cloud.branch || "main";
  $("autoSyncCloud").checked = Boolean(cloud.autoSync);
  $("cloudStatus").textContent = cloud.token && cloud.repo ? `已连接 ${cloud.repo}` : "未配置 GitHub";
}

function renderSelectionStrip() {
  $("currentClassLabel").textContent = currentClass()?.name || "未选择";
  $("currentStudentLabel").textContent = currentStudent()?.name || "未选择";
  $("currentAssignmentLabel").textContent = currentAssignment()?.title || "未选择";
}

function renderSingleEvaluation() {
  const student = currentStudent();
  const assignment = currentAssignment();
  const evaluation = getEvaluation();
  selectedGrade = evaluation?.grade || "";
  $("gradeTitle").textContent = student && assignment ? `${student.name} · 《${assignment.title}》` : "请先选择学生和课题";
  $("singleGradeButtons").innerHTML = grades.map((grade) => `<button class="${selectedGrade === grade ? "active" : ""}" data-grade="${grade}">${grade}</button>`).join("");
  $("singleGradeButtons").querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      selectedGrade = button.dataset.grade;
      $("commentText").value = gradeComments[selectedGrade];
      $("zeroStateWrap").classList.toggle("hidden", selectedGrade !== "0");
      renderSingleEvaluation();
    });
  });
  $("zeroStateWrap").classList.toggle("hidden", selectedGrade !== "0");
  $("zeroStateSelect").value = evaluation?.zeroState || "none";
  $("commentText").value = evaluation?.comment || (selectedGrade ? gradeComments[selectedGrade] : "");
}

function saveCurrentEvaluation() {
  const student = currentStudent();
  const assignment = currentAssignment();
  if (!student || !assignment || !selectedGrade) {
    alert("请先选择学生、课题和等级。");
    return;
  }
  const key = evaluationKey(student.id, assignment.id);
  state.evaluations[key] = {
    ...(state.evaluations[key] || {}),
    classId: currentClass().id,
    studentId: student.id,
    assignmentId: assignment.id,
    grade: selectedGrade,
    zeroState: selectedGrade === "0" ? $("zeroStateSelect").value : "",
    comment: $("commentText").value.trim() || gradeComments[selectedGrade],
    updatedAt: new Date().toISOString()
  };
  saveLocal("作品评价已保存");
}

function saveCurrentPhoto(event) {
  const file = event.target.files?.[0];
  const student = currentStudent();
  const assignment = currentAssignment();
  if (!file || !student || !assignment) return;
  const reader = new FileReader();
  reader.onload = () => {
    const key = evaluationKey(student.id, assignment.id);
    state.evaluations[key] = {
      ...(state.evaluations[key] || {}),
      classId: currentClass().id,
      studentId: student.id,
      assignmentId: assignment.id,
      photo: reader.result,
      updatedAt: new Date().toISOString()
    };
    saveLocal("作品照片已保存");
  };
  reader.readAsDataURL(file);
}

function renderBulkGrades() {
  $("bulkGrades").innerHTML = grades.map((grade) => `<button data-grade="${grade}">给勾选 ${grade}</button>`).join("");
  $("bulkGrades").querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      const assignment = currentAssignment();
      if (!assignment || !selectedBulkStudents.size) {
        alert("请先选择课题并勾选学生。");
        return;
      }
      selectedBulkStudents.forEach((studentId) => {
        const key = evaluationKey(studentId, assignment.id);
        state.evaluations[key] = {
          ...(state.evaluations[key] || {}),
          classId: currentClass().id,
          studentId,
          assignmentId: assignment.id,
          grade: button.dataset.grade,
          zeroState: button.dataset.grade === "0" ? "none" : "",
          comment: gradeComments[button.dataset.grade],
          updatedAt: new Date().toISOString()
        };
      });
      saveLocal("批量评分已保存");
    });
  });
}

function renderClassGradeList() {
  const cls = currentClass();
  const assignment = currentAssignment();
  const list = $("classGradeList");
  if (!cls.students.length || !assignment) {
    list.innerHTML = `<div class="summary-card"><strong>先导入学生并创建课题</strong><span>左侧完成后，这里会显示全班速评名单。</span></div>`;
    return;
  }
  list.innerHTML = cls.students.map((student) => {
    const evaluation = getEvaluation(student.id, assignment.id);
    return `
      <article class="student-card">
        <header>
          <label><input type="checkbox" data-student="${student.id}" ${selectedBulkStudents.has(student.id) ? "checked" : ""} />${escapeHtml(student.name)}</label>
          <span class="pill">${evaluation?.grade || "未评"}</span>
        </header>
        <span>表现分：${behaviorTotal(student.id) > 0 ? "+" : ""}${behaviorTotal(student.id)}</span>
      </article>
    `;
  }).join("");
  list.querySelectorAll("input[type='checkbox']").forEach((box) => {
    box.addEventListener("change", () => {
      if (box.checked) selectedBulkStudents.add(box.dataset.student);
      else selectedBulkStudents.delete(box.dataset.student);
    });
  });
}

function saveBehavior() {
  const student = currentStudent();
  const score = Number($("behaviorScore").value || 0);
  if (!student || !score) {
    alert("请先选择学生和表现分。");
    return;
  }
  state.behavior.unshift({
    id: uid(),
    classId: currentClass().id,
    studentId: student.id,
    assignmentId: currentAssignment()?.id || "",
    date: $("behaviorDate").value || today(),
    score,
    reason: $("behaviorReason").value,
    note: ""
  });
  saveLocal("平时表现已保存");
}

function renderBehavior() {
  const student = currentStudent();
  $("behaviorTitle").textContent = student ? `记录 ${student.name} 的课堂表现` : "请先选择学生";
  const items = state.behavior.filter((item) => item.classId === currentClass()?.id && (!student || item.studentId === student.id));
  $("behaviorLog").innerHTML = items.length
    ? items.map((item) => `<div class="log-item"><strong>${item.score > 0 ? "+" : ""}${item.score}</strong> <span>${item.date} · ${escapeHtml(item.reason || "未填原因")} ${escapeHtml(item.note || "")}</span></div>`).join("")
    : `<div class="summary-card"><strong>暂无表现记录</strong><span>选择学生后，可记录加分或减分。</span></div>`;
}

function renderSummary() {
  const cls = currentClass();
  const classEvaluations = Object.values(state.evaluations).filter((item) => item.classId === cls.id);
  const missing = classEvaluations.filter((item) => item.grade === "0" && item.zeroState === "missing").length;
  const exempt = classEvaluations.filter((item) => item.grade === "0" && item.zeroState === "none").length;
  const behaviorSum = state.behavior.filter((item) => item.classId === cls.id).reduce((sum, item) => sum + Number(item.score), 0);
  $("summaryCards").innerHTML = [
    [`${cls.students.length} 名`, "学生", "当前班级名单"],
    [`${cls.assignments.length} 次`, "课题", "本学期作品记录"],
    [`${missing} 次`, "未交", `另有 ${exempt} 次无作业/不考核`],
    [`${behaviorSum > 0 ? "+" : ""}${behaviorSum}`, "表现", "全班表现分合计"]
  ].map(([value, title, sub]) => `<article class="summary-card"><strong>${value}</strong><span>${title} · ${sub}</span></article>`).join("");

  const counts = Object.fromEntries(grades.map((grade) => [grade, 0]));
  classEvaluations.forEach((item) => {
    if (item.grade === "0" && item.zeroState === "none") return;
    if (item.grade) counts[item.grade] += 1;
  });
  const max = Math.max(1, ...Object.values(counts));
  $("gradeChart").innerHTML = grades.map((grade) => `
    <div class="bar-row">
      <span>${grade}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(counts[grade] / max) * 100}%"></div></div>
      <strong>${counts[grade]}</strong>
    </div>
  `).join("");
}

function renderFeedback() {
  const student = currentStudent();
  const cls = currentClass();
  if (!student) {
    $("feedbackSheet").innerHTML = "<h2>暂无学生</h2><p>导入名单并选择学生后，可生成家长反馈单。</p>";
    return;
  }
  const records = cls.assignments.map((assignment) => ({
    assignment,
    evaluation: getEvaluation(student.id, assignment.id)
  })).filter((item) => item.evaluation);
  const behavior = state.behavior.filter((item) => item.classId === cls.id && item.studentId === student.id);
  const total = behaviorTotal(student.id);
  const good = records.filter((item) => item.evaluation.grade === "优+" || item.evaluation.grade === "优").length;
  const missing = records.filter((item) => item.evaluation.grade === "0" && item.evaluation.zeroState === "missing").length;
  $("feedbackSheet").innerHTML = `
    <span class="sticker">${escapeHtml(state.term)}</span>
    <h2>${escapeHtml(student.name)} · 美术学习反馈单</h2>
    <p>${escapeHtml(student.name)}本学期共记录 ${records.length} 次作品评价，其中优秀表现 ${good} 次，未交 ${missing} 次，平时表现分 ${total > 0 ? "+" : ""}${total}。希望继续保持观察、想象与表达的热情，把每次创作完成得更充分。</p>
    <h3>作品记录</h3>
    <ul>${records.map(({ assignment, evaluation }) => `<li>${assignment.date}《${escapeHtml(assignment.title)}》：${evaluation.grade}${evaluation.grade === "0" ? `（${evaluation.zeroState === "missing" ? "未交作业" : "无作业/不考核"}）` : ""}。${escapeHtml(evaluation.comment || "")}</li>`).join("") || "<li>暂无作品评价。</li>"}</ul>
    <h3>平时表现</h3>
    <ul>${behavior.map((item) => `<li>${item.date}：${item.score > 0 ? "+" : ""}${item.score} ${escapeHtml(item.reason || "")} ${escapeHtml(item.note || "")}</li>`).join("") || "<li>暂无表现记录。</li>"}</ul>
  `;
}

function exportCsv() {
  const cls = currentClass();
  const rows = [["班级", "学期", "学生", "课题", "日期", "等级", "0状态", "评语", "表现分合计"]];
  cls.students.forEach((student) => {
    cls.assignments.forEach((assignment) => {
      const evaluation = getEvaluation(student.id, assignment.id) || {};
      rows.push([
        cls.name,
        state.term,
        student.name,
        assignment.title,
        assignment.date,
        evaluation.grade || "",
        evaluation.grade === "0" ? (evaluation.zeroState === "missing" ? "未交作业" : "无作业/不考核") : "",
        evaluation.comment || "",
        behaviorTotal(student.id)
      ]);
    });
  });
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${cls.name}-${state.term}-美术评价.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function queueAutoSync() {
  if (!cloud.autoSync || !cloud.token || !cloud.repo || isCloudBusy) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => pushToGitHub(false), 900);
}

async function pushToGitHub(showAlerts = true) {
  if (showAlerts) saveCloudConfig();
  if (!cloud.token || !cloud.repo || !cloud.path) {
    if (showAlerts) alert("请先填写 GitHub Token、仓库和数据文件路径。");
    return;
  }
  try {
    isCloudBusy = true;
    setSaveStatus("正在同步到 GitHub...");
    const sha = await getGitHubFileSha();
    const body = {
      message: `保存花菜美术评价数据 ${new Date().toLocaleString("zh-CN")}`,
      content: toBase64(JSON.stringify(state, null, 2)),
      branch: cloud.branch || "main"
    };
    if (sha) body.sha = sha;
    const res = await githubFetch(fileApiUrl(false), { method: "PUT", body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    setSaveStatus("已同步到 GitHub 云端");
  } catch (error) {
    console.error(error);
    if (showAlerts) alert("同步失败，请检查 Token 权限、仓库名称、分支和路径。");
    setSaveStatus("GitHub 同步失败");
  } finally {
    isCloudBusy = false;
  }
}

async function pullFromGitHub() {
  saveCloudConfig();
  if (!cloud.token || !cloud.repo || !cloud.path) {
    alert("请先填写 GitHub Token、仓库和数据文件路径。");
    return;
  }
  try {
    isCloudBusy = true;
    setSaveStatus("正在从 GitHub 读取...");
    const res = await githubFetch(fileApiUrl(true));
    if (!res.ok) throw new Error(await res.text());
    const file = await res.json();
    state = JSON.parse(fromBase64(file.content));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    selectedBulkStudents = new Set();
    setSaveStatus("已从 GitHub 读取数据");
    render();
  } catch (error) {
    console.error(error);
    alert("读取失败，请确认云端文件已存在，且 Token 有读取权限。");
    setSaveStatus("GitHub 读取失败");
  } finally {
    isCloudBusy = false;
  }
}

async function getGitHubFileSha() {
  const res = await githubFetch(fileApiUrl(true));
  if (res.status === 404) return "";
  if (!res.ok) throw new Error(await res.text());
  const file = await res.json();
  return file.sha;
}

function fileApiUrl(withRef = true) {
  const base = `https://api.github.com/repos/${cloud.repo}/contents/${cloud.path}`;
  return withRef ? `${base}?ref=${encodeURIComponent(cloud.branch || "main")}` : base;
}

function githubFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${cloud.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {})
    }
  });
}

function toBase64(text) {
  return btoa(unescape(encodeURIComponent(text)));
}

function fromBase64(text) {
  return decodeURIComponent(escape(atob(text.replace(/\s/g, ""))));
}

function setSaveStatus(text) {
  $("saveStatus").textContent = text;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

bindEvents();
render();
