import React, { useState, useEffect } from 'react';
import { 
  BookOpen, 
  GraduationCap, 
  Plus, 
  Trash2, 
  Save, 
  RotateCcw, 
  CheckCircle2, 
  AlertCircle, 
  HelpCircle, 
  Star, 
  Eye, 
  Sparkles, 
  Layers, 
  MessageSquare, 
  CheckSquare,
  Search,
  Check,
  ChevronDown,
  ChevronUp,
  UserCheck,
  ShieldCheck
} from 'lucide-react';
import { 
  getSubjectConfig, 
  getAllSubjectConfigs,
  saveCourseOutcomes, 
  addSubjectQuestion, 
  deleteSubjectQuestion, 
  getDefaultCourseOutcomes,
  getAllQuestionsForSubject,
  normalizeSubjectKey,
  getAllCoursesList,
  getAllFacultyAllocations,
  isCoordinatorSubject
} from '../../services/dataService';

export default function SubjectFormManager({ 
  coordinator, 
  assignedSubjects = [], 
  isAdmin = false,
  initialSubject = null,
  onSubjectChange = null
}) {
  const allCourses = getAllCoursesList();
  const allFaculty = getAllFacultyAllocations();
  const [allConfigs, setAllConfigs] = useState(getAllSubjectConfigs());
  const [showAuditTable, setShowAuditTable] = useState(false);
  const [auditFilter, setAuditFilter] = useState('ALL'); // 'ALL', 'CONFIGURED', 'BENCHMARK'

  // Resolve assigned subjects into canonical course objects
  const assignedList = (isAdmin 
    ? allCourses.map(c => c.code)
    : (assignedSubjects.length > 0 ? assignedSubjects : ['EMT11011'])
  ).map(raw => {
    const normCode = normalizeSubjectKey(raw);
    const catalogMatch = allCourses.find(c => c.code === normCode);
    return {
      raw,
      code: normCode || raw,
      name: catalogMatch?.name || raw,
      label: catalogMatch ? `${catalogMatch.code} — ${catalogMatch.name}` : raw
    };
  });

  const [selectedSubject, setSelectedSubject] = useState(() => 
    initialSubject || (assignedList.length > 0 ? assignedList[0].code : 'EMT11011')
  );

  useEffect(() => {
    if (initialSubject && initialSubject !== selectedSubject) {
      setSelectedSubject(initialSubject);
    }
  }, [initialSubject]);

  // CO state
  const [courseOutcomes, setCourseOutcomes] = useState('');
  const [coSavedMsg, setCoSavedMsg] = useState('');

  // Questions state
  const [subjectQuestions, setSubjectQuestions] = useState([]);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [questionMsg, setQuestionMsg] = useState('');

  // Live preview state
  const [showPreview, setShowPreview] = useState(false);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);

  // Find active course metadata
  const currentCourse = allCourses.find(c => c.code === selectedSubject) || 
    assignedList.find(c => c.code === selectedSubject) || 
    { code: selectedSubject, name: selectedSubject };

  // Assigned faculty / coordinator lookup for current course
  const currentCoordinator = allFaculty.find(f => 
    f.role === 'Course Coordinator' && isCoordinatorSubject(selectedSubject, currentCourse.name, '', f)
  ) || allFaculty.find(f => 
    isCoordinatorSubject(selectedSubject, currentCourse.name, '', f)
  );

  // Load subject config whenever selectedSubject changes
  const loadConfig = () => {
    if (!selectedSubject) return;
    const cfg = getSubjectConfig(selectedSubject, currentCourse.name);
    setCourseOutcomes(cfg.courseOutcomes || getDefaultCourseOutcomes(selectedSubject, currentCourse.name));
    setSubjectQuestions(cfg.subjectQuestions || []);
    setAllConfigs(getAllSubjectConfigs());
  };

  useEffect(() => {
    loadConfig();
  }, [selectedSubject]);

  const handleSelectSubject = (code) => {
    setSelectedSubject(code);
    if (onSubjectChange) onSubjectChange(code);
  };

  // Check if current subject has custom outcomes saved
  const normKey = normalizeSubjectKey(selectedSubject, currentCourse.name);
  const isCustomCOConfigured = !!(
    (allConfigs[normKey]?.courseOutcomes && allConfigs[normKey]?.courseOutcomes.trim().length > 0) ||
    (allConfigs[selectedSubject]?.courseOutcomes && allConfigs[selectedSubject]?.courseOutcomes.trim().length > 0)
  );

  // Handle Save CO
  const handleSaveOutcomes = (e) => {
    e.preventDefault();
    if (!courseOutcomes.trim()) {
      alert('Course Outcomes text cannot be empty.');
      return;
    }
    saveCourseOutcomes(selectedSubject, courseOutcomes.trim(), currentCourse.name);
    setCoSavedMsg('Course Outcomes saved successfully and synced with student evaluation form.');
    setAllConfigs(getAllSubjectConfigs());
    setTimeout(() => setCoSavedMsg(''), 4000);
  };

  // Handle Reset CO to defaults
  const handleResetOutcomes = () => {
    if (window.confirm(`Reset Course Outcomes for ${selectedSubject} to institutional default benchmarks?`)) {
      const def = getDefaultCourseOutcomes(selectedSubject, currentCourse.name);
      setCourseOutcomes(def);
      saveCourseOutcomes(selectedSubject, def, currentCourse.name);
      setCoSavedMsg('Reset to default Course Outcomes.');
      setAllConfigs(getAllSubjectConfigs());
      setTimeout(() => setCoSavedMsg(''), 3000);
    }
  };

  // Handle Add Subject-Specific Question
  const handleAddQuestion = (e) => {
    e.preventDefault();
    if (!newQuestionText.trim()) return;

    addSubjectQuestion(selectedSubject, {
      category: 'Course-Specific Parameter',
      text: newQuestionText.trim()
    }, currentCourse.name);

    setNewQuestionText('');
    loadConfig();
    setQuestionMsg('New subject-specific question added to student form.');
    setTimeout(() => setQuestionMsg(''), 3500);
  };

  // Handle Delete Subject-Specific Question
  const handleDeleteQuestion = (qId, text) => {
    if (window.confirm(`Are you sure you want to remove this question?\n"${text}"`)) {
      deleteSubjectQuestion(selectedSubject, qId, currentCourse.name);
      loadConfig();
      setQuestionMsg('Question removed from student evaluation form.');
      setTimeout(() => setQuestionMsg(''), 3000);
    }
  };

  const allQuestionsForPreview = getAllQuestionsForSubject(selectedSubject, currentCourse.name);

  // Generate audit summary for all subjects
  const auditList = allCourses.map(course => {
    const norm = normalizeSubjectKey(course.code, course.name);
    const cfg = allConfigs[norm] || allConfigs[course.code] || {};
    const hasCustomCO = !!(cfg.courseOutcomes && cfg.courseOutcomes.trim().length > 0);
    const qCount = Array.isArray(cfg.subjectQuestions) ? cfg.subjectQuestions.length : 0;
    const coord = allFaculty.find(f => 
      f.role === 'Course Coordinator' && isCoordinatorSubject(course.code, course.name, '', f)
    ) || allFaculty.find(f => 
      isCoordinatorSubject(course.code, course.name, '', f)
    );

    return {
      code: course.code,
      name: course.name,
      credits: course.credits || 3,
      hasCustomCO,
      coTextLength: hasCustomCO ? cfg.courseOutcomes.trim().length : 0,
      questionCount: qCount,
      coordinatorName: coord ? coord.name : 'Faculty Not Assigned',
      coordinatorRole: coord ? coord.role : null,
      coordinatorEmail: coord ? coord.email : null
    };
  });

  const filteredAudit = auditList.filter(item => {
    if (auditFilter === 'CONFIGURED') return item.hasCustomCO || item.questionCount > 0;
    if (auditFilter === 'BENCHMARK') return !item.hasCustomCO && item.questionCount === 0;
    return true;
  });

  const totalCOConfigured = auditList.filter(a => a.hasCustomCO).length;
  const totalQuestionsConfigured = auditList.filter(a => a.questionCount > 0).length;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl text-white flex items-center justify-center font-bold shadow-xs ${
              isAdmin ? 'bg-indigo-600' : 'bg-blue-600'
            }`}>
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Course Outcomes & Subject Questions Configuration
                </h3>
                <span className={`text-xs font-mono px-2 py-0.5 rounded-full font-bold ${
                  isAdmin ? 'bg-indigo-100 text-indigo-800' : 'bg-blue-100 text-blue-800'
                }`}>
                  {isAdmin ? 'Admin Subject Oversight' : 'Course Coordinator Form Builder'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAdmin 
                  ? 'Audit and manage Course Outcomes, Course Objectives, and faculty-added custom questions for all subjects in the curriculum.'
                  : 'Define the mandatory Program/Course Outcomes students must review, and configure customized subject-specific evaluation questions.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                onClick={() => setShowAuditTable(!showAuditTable)}
                className={`text-xs font-semibold px-3 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer border ${
                  showAuditTable 
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700' 
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                <span>{showAuditTable ? 'Hide Status Table' : 'All Subjects Status Audit'}</span>
                {showAuditTable ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            )}

            <button
              onClick={() => setShowPreview(!showPreview)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer border border-slate-300"
            >
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              <span>{showPreview ? 'Hide Student Preview' : 'Preview Student Form'}</span>
            </button>
          </div>
        </div>

        {/* Admin KPI Overview Cards (Visible when Admin) */}
        {isAdmin && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Total FY Courses
                </div>
                <div className="text-xl font-bold font-mono text-slate-800">
                  {allCourses.length} Subjects
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Custom CO Configured
                </div>
                <div className="text-xl font-bold font-mono text-emerald-700">
                  {totalCOConfigured} / {allCourses.length}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                  Custom Questions Added
                </div>
                <div className="text-xl font-bold font-mono text-indigo-700">
                  {totalQuestionsConfigured} / {allCourses.length}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
            </div>
          </div>
        )}

        {/* Expandable All-Subjects Status Audit Table (Admin only) */}
        {isAdmin && showAuditTable && (
          <div className="border border-indigo-200 rounded-xl overflow-hidden bg-slate-50/60 transition-all">
            <div className="p-3 bg-indigo-50/80 border-b border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-700" />
                <span className="text-xs font-bold text-slate-900">
                  Faculty Outcomes & Question Status by Course
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-[11px] text-slate-500 font-medium">Filter:</span>
                <button
                  onClick={() => setAuditFilter('ALL')}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition ${
                    auditFilter === 'ALL' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-300'
                  }`}
                >
                  All ({auditList.length})
                </button>
                <button
                  onClick={() => setAuditFilter('CONFIGURED')}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition ${
                    auditFilter === 'CONFIGURED' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-300'
                  }`}
                >
                  Faculty Configured ({auditList.filter(a => a.hasCustomCO || a.questionCount > 0).length})
                </button>
                <button
                  onClick={() => setAuditFilter('BENCHMARK')}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition ${
                    auditFilter === 'BENCHMARK' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-300'
                  }`}
                >
                  Benchmark Default ({auditList.filter(a => !a.hasCustomCO && a.questionCount === 0).length})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Assigned Faculty / Coordinator</th>
                    <th className="py-2.5 px-3">Course Outcomes (CO)</th>
                    <th className="py-2.5 px-3">Subject Questions</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filteredAudit.map((item) => (
                    <tr 
                      key={item.code}
                      className={`hover:bg-blue-50/50 transition cursor-pointer ${
                        selectedSubject === item.code ? 'bg-blue-50/80 font-semibold' : ''
                      }`}
                      onClick={() => handleSelectSubject(item.code)}
                    >
                      <td className="py-2 px-3">
                        <span className="font-mono font-bold text-blue-700">{item.code}</span>
                        <span className="text-slate-600 ml-1.5">{item.name}</span>
                      </td>
                      <td className="py-2 px-3 text-slate-800">
                        <div className="flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                          <span>{item.coordinatorName}</span>
                          {item.coordinatorRole === 'Course Coordinator' && (
                            <span className="text-[9px] bg-blue-100 text-blue-800 px-1 rounded font-bold">
                              Coordinator
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        {item.hasCustomCO ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Configured ({item.coTextLength} chars)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                            Default Benchmark
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {item.questionCount > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                            <Sparkles className="w-3 h-3 text-indigo-600" />
                            {item.questionCount} Custom Added
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            0 Custom Questions
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSubject(item.code);
                          }}
                          className={`px-2.5 py-1 rounded text-xs font-bold transition cursor-pointer ${
                            selectedSubject === item.code 
                              ? 'bg-blue-600 text-white' 
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {selectedSubject === item.code ? 'Selected' : 'Select'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Course Selection Pills / Dropdown */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-blue-600" />
              <span>{isAdmin ? 'Select Subject:' : 'Assigned Subject:'}</span>
            </span>
            {assignedList.map(item => {
              const audit = auditList.find(a => a.code === item.code);
              const isSelected = selectedSubject === item.code;
              return (
                <button
                  key={item.code}
                  onClick={() => handleSelectSubject(item.code)}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-white'
                  }`}
                >
                  <BookOpen className="w-3 h-3" />
                  <span>{item.label}</span>
                  {isAdmin && audit && (
                    <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold ml-0.5 ${
                      isSelected 
                        ? 'bg-blue-500 text-white' 
                        : audit.hasCustomCO || audit.questionCount > 0 
                          ? 'bg-emerald-100 text-emerald-800' 
                          : 'bg-slate-200 text-slate-600'
                    }`}>
                      {audit.hasCustomCO ? 'CO✓' : 'CO'} • {audit.questionCount}Q
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500 font-medium">Or select course:</span>
            <select
              value={selectedSubject}
              onChange={(e) => handleSelectSubject(e.target.value)}
              className="text-xs font-semibold px-2.5 py-1.5 border border-slate-300 rounded-lg bg-slate-50 focus:ring-1 focus:ring-blue-600"
            >
              {allCourses.map(c => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Grid: Left = Course Outcomes Editor; Right = Subject Questions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SECTION 1: COURSE OUTCOMES AND COURSE OBJECTIVES */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">
                  Course Outcomes and Course Objectives
                </h4>
                <p className="text-[11px] text-slate-500">
                  Rendered in the student evaluation modal with mandatory acknowledgment
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded border border-amber-200 uppercase tracking-wider">
                Student Checkbox
              </span>
            </div>
          </div>

          {/* Admin Faculty Assignment Banner */}
          {isAdmin && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-slate-700">
                  Faculty: <strong className="text-slate-900">{currentCoordinator ? currentCoordinator.name : 'Department of First Year B. Tech.'}</strong>
                  {currentCoordinator?.email && (
                    <span className="text-[11px] text-slate-500 ml-1">({currentCoordinator.email})</span>
                  )}
                </span>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded border self-start sm:self-auto ${
                isCustomCOConfigured 
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200' 
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}>
                {isCustomCOConfigured ? '✓ Configured by Faculty' : 'Benchmark Default'}
              </span>
            </div>
          )}

          <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-blue-900 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <span>Student Form Behavior</span>
            </p>
            <p className="text-[11px] leading-relaxed text-slate-600">
              Students will read these Course Outcomes and must check:
              <strong className="block text-slate-900 mt-0.5 bg-white p-1.5 rounded border border-blue-200 font-mono text-[11px]">
                "I have read all the CO and now proceeding for feedback"
              </strong>
              before the form allows submission.
            </p>
          </div>

          <form onSubmit={handleSaveOutcomes} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Course Outcomes and Course Objectives
              </label>
              <textarea
                value={courseOutcomes}
                onChange={(e) => setCourseOutcomes(e.target.value)}
                rows={10}
                placeholder="Enter Course Outcomes (e.g. CO1: ..., CO2: ...)"
                className="w-full text-xs sm:text-sm font-sans p-3 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 bg-slate-50/60 leading-relaxed"
                required
              />
            </div>

            {coSavedMsg && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{coSavedMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleResetOutcomes}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 px-3 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer border border-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>Reset to Defaults</span>
              </button>

              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-lg shadow-sm transition flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Course Outcomes</span>
              </button>
            </div>
          </form>
        </div>

        {/* SECTION 2: SUBJECT-SPECIFIC FEEDBACK QUESTIONS */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">
                  Subject-Specific Questions
                </h4>
                <p className="text-[11px] text-slate-500">
                  Custom evaluation questions added by Course Coordinator for {selectedSubject}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded border border-indigo-200 uppercase tracking-wider">
              {subjectQuestions.length} Custom Added
            </span>
          </div>

          {/* Add Question Form */}
          <form onSubmit={handleAddQuestion} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>Add Subject-Specific Question</span>
            </h5>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Question / Evaluation Parameter Prompt
              </label>
              <textarea
                value={newQuestionText}
                onChange={(e) => setNewQuestionText(e.target.value)}
                placeholder="e.g. Practical laboratory demonstrations and coding sessions effectively reinforced the theoretical lectures."
                rows={2}
                className="w-full text-xs p-2.5 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                required
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-xs border border-slate-700"
              >
                <Plus className="w-3.5 h-3.5 text-blue-400" />
                <span>Add Question to Form</span>
              </button>
            </div>
          </form>

          {questionMsg && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{questionMsg}</span>
            </div>
          )}

          {/* List of Subject Questions */}
          <div className="space-y-2.5 pt-1">
            <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
              Configured Subject Questions ({subjectQuestions.length})
            </label>

            {subjectQuestions.length === 0 ? (
              <div className="text-center p-6 bg-slate-50 rounded-xl border border-dashed border-slate-300 space-y-1">
                <HelpCircle className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">No subject-specific questions added yet</p>
                <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                  Only standard institutional questions will be displayed. Add tailored questions above to evaluate course-specific topics.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {subjectQuestions.map((sq, idx) => (
                  <div
                    key={sq.id}
                    className="p-3 bg-blue-50/40 rounded-lg border border-blue-200 flex items-start justify-between gap-3 hover:border-blue-300 transition"
                  >
                    <div className="space-y-1 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                          Custom Question #{idx + 1}
                        </span>
                      </div>
                      <p className="text-xs text-slate-800 font-medium leading-relaxed">
                        {sq.text || sq.question}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] text-amber-500 pt-0.5">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        <span className="text-slate-500">Rating Scale: 1 to 5 Points</span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleDeleteQuestion(sq.id, sq.text)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                      title="Remove question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 3: LIVE STUDENT FORM PREVIEW (WHEN TOGGLED) */}
      {showPreview && (
        <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-xl border-2 border-blue-500/30 space-y-4 animate-in fade-in duration-200">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Eye className="w-5 h-5 text-blue-400" />
              <h4 className="font-bold text-sm text-white flex items-center gap-2">
                <span>Live Student Form Preview</span>
                <span className="text-xs bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded border border-blue-400/30">
                  {selectedSubject}
                </span>
              </h4>
            </div>
            <span className="text-xs text-slate-400">
              This is the exact view students see when opening the feedback evaluation
            </span>
          </div>

          {/* Rendered Mock Modal Content */}
          <div className="bg-white text-slate-900 rounded-xl p-5 space-y-5 border border-slate-200 max-h-96 overflow-y-auto">
            {/* The Course Outcomes Block */}
            <div className="bg-gradient-to-br from-blue-50 to-slate-50 border-2 border-blue-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-blue-200 pb-2">
                <div className="flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-blue-700" />
                  <span className="text-xs font-bold text-slate-900">
                    Course Outcomes and Course Objectives — {selectedSubject}
                  </span>
                </div>
                <span className="text-[10px] font-bold bg-blue-600 text-white px-2 py-0.5 rounded">
                  Mandatory Review
                </span>
              </div>

              <div className="bg-white border border-blue-100 rounded-lg p-3 text-xs text-slate-700 whitespace-pre-line leading-relaxed font-sans max-h-36 overflow-y-auto">
                {courseOutcomes}
              </div>

              <label className="flex items-center gap-2.5 p-2.5 bg-white rounded-lg border border-blue-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={previewConfirmed}
                  onChange={(e) => setPreviewConfirmed(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-600"
                />
                <span className={`text-xs ${previewConfirmed ? 'text-blue-900 font-bold' : 'text-slate-800 font-semibold'}`}>
                  I have read all the CO and now proceeding for feedback
                </span>
              </label>
            </div>

            {/* Questions preview */}
            <div className="space-y-3">
              <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center justify-between">
                <span>Evaluation Parameters ({allQuestionsForPreview.length})</span>
                <span className="text-[11px] text-slate-500 font-normal">Rating Scale: 1 to 5</span>
              </h5>

              {allQuestionsForPreview.map((q, i) => (
                <div 
                  key={q.id}
                  className={`p-3 rounded-lg border text-xs ${
                    q.isSubjectSpecific ? 'bg-indigo-50/50 border-indigo-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-blue-700 text-[11px]">
                      Parameter {i + 1} • {q.category}
                    </span>
                    {q.isSubjectSpecific && (
                      <span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">
                        Course-Specific
                      </span>
                    )}
                  </div>
                  <p className="text-slate-800">{q.text || q.question}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}