import React, { useState, useEffect, useMemo } from 'react';
import { 
  School, 
  BookOpen, 
  Layers, 
  Plus, 
  Trash2, 
  Copy, 
  Check, 
  RotateCcw, 
  Search, 
  Filter, 
  AlertCircle, 
  CheckCircle2, 
  ChevronRight, 
  User, 
  Award, 
  Sparkles, 
  SlidersHorizontal, 
  CheckSquare, 
  X,
  GraduationCap,
  Users
} from 'lucide-react';
import { 
  getAllDivisionSubjectAssignments, 
  updateDivisionSubjects, 
  bulkAssignSubjectsToDivisions, 
  resetDivisionSubjects, 
  getAllCoursesList, 
  getAllFacultyAllocations, 
  getAllStudentsList, 
  getDivisionsList 
} from '../../services/dataService';

export default function ClassSubjectAssignment() {
  const allDivisions = getDivisionsList();
  const allCourses = getAllCoursesList();
  const allFaculty = getAllFacultyAllocations();
  const allStudents = getAllStudentsList();

  const [assignments, setAssignments] = useState(() => getAllDivisionSubjectAssignments());
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [msg, setMsg] = useState('');

  // Bulk Modal State
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkSelectedDivs, setBulkSelectedDivs] = useState([]);
  const [bulkSelectedCourses, setBulkSelectedCourses] = useState([]);
  const [bulkMode, setBulkMode] = useState('replace'); // 'replace' | 'add'

  // Copy Modal State
  const [copySourceDiv, setCopySourceDiv] = useState(null);
  const [copyTargetDivs, setCopyTargetDivs] = useState([]);

  // Per-division new subject selection state { [divName]: courseCode }
  const [selectedNewCourse, setSelectedNewCourse] = useState({});

  const reloadData = () => {
    setAssignments(getAllDivisionSubjectAssignments());
  };

  useEffect(() => {
    reloadData();
    const handleSync = () => reloadData();
    window.addEventListener('mitwpu_supabase_synced', handleSync);
    return () => window.removeEventListener('mitwpu_supabase_synced', handleSync);
  }, []);

  const showNotification = (text) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 4000);
  };

  // Student count per division
  const studentCountMap = useMemo(() => {
    const map = {};
    allDivisions.forEach(div => {
      map[div] = allStudents.filter(s => s.division === div).length;
    });
    return map;
  }, [allStudents, allDivisions]);

  // Department helper
  const getDepartmentForDivision = (divName) => {
    if (divName.includes('CSE AIDS')) return 'CSE AI & Data Science';
    if (divName.includes('CSE CSF')) return 'CSE Cyber Security';
    if (divName.includes('CSE CLOUD')) return 'CSE Cloud Computing';
    if (divName.includes('CSE')) return 'Computer Science & Engineering';
    if (divName.includes('AIML')) return 'ECE AI & Machine Learning';
    if (divName.includes('SEM VLSI')) return 'Semiconductor & VLSI';
    if (divName.includes('E&CE')) return 'Electronics & Computer Eng.';
    if (divName.includes('ECE')) return 'Electronics & Comm. Eng.';
    if (divName.includes('REN ENE')) return 'Renewable Energy Engineering';
    if (divName.includes('MECH ROBO')) return 'Mechanical & Robotics';
    if (divName.includes('MECH')) return 'Mechanical Engineering';
    if (divName.includes('CIVIL SMART')) return 'Smart Infrastructure & Civil';
    if (divName.includes('CIVIL')) return 'Civil Engineering';
    if (divName.includes('CHEM')) return 'Chemical Engineering';
    if (divName.includes('MSE')) return 'Materials Science & Eng.';
    if (divName.includes('PETRO')) return 'Petroleum Engineering';
    if (divName.includes('BIO')) return 'Bioengineering';
    return 'First Year Engineering';
  };

  const getDeptCategory = (divName) => {
    if (divName.includes('CSE')) return 'CSE';
    if (divName.includes('ECE') || divName.includes('E&CE') || divName.includes('VLSI')) return 'ECE';
    if (divName.includes('MECH') || divName.includes('REN ENE')) return 'MECH';
    if (divName.includes('CIVIL')) return 'CIVIL';
    if (divName.includes('BIO') || divName.includes('CHEM') || divName.includes('MSE') || divName.includes('PETRO')) return 'BIO_CHEM';
    return 'OTHER';
  };

  // Filter divisions
  const filteredDivisions = allDivisions.filter(div => {
    const q = search.toLowerCase().trim();
    const matchesSearch = !q || div.toLowerCase().includes(q) || getDepartmentForDivision(div).toLowerCase().includes(q);
    
    let matchesDept = true;
    if (deptFilter !== 'ALL') {
      matchesDept = getDeptCategory(div) === deptFilter;
    }

    return matchesSearch && matchesDept;
  });

  // KPI Calculations
  const totalAllocations = Object.values(assignments).reduce((sum, list) => sum + (list ? list.length : 0), 0);
  const avgSubjects = (totalAllocations / (allDivisions.length || 1)).toFixed(1);
  const configuredClasses = Object.keys(assignments).filter(d => assignments[d] && assignments[d].length > 0).length;

  // Add subject to a specific division
  const handleAddSubjectToDivision = (divName) => {
    const courseCode = selectedNewCourse[divName];
    if (!courseCode) {
      alert('Please select a subject to add.');
      return;
    }

    const courseCatalog = allCourses.find(c => c.code === courseCode);
    if (!courseCatalog) return;

    const currentSubjects = assignments[divName] || [];
    if (currentSubjects.some(c => c.code === courseCode)) {
      alert(`${courseCode} is already assigned to ${divName}.`);
      return;
    }

    // Auto-resolve faculty instructor allocated to this division/subject
    const matchFaculty = allFaculty.find(f => 
      (f.assignedDivisions.includes(divName) || f.assignedDivisions.includes('All Divisions')) &&
      (f.subjects.some(s => s.toLowerCase().includes(courseCatalog.name.toLowerCase()) || courseCatalog.name.toLowerCase().includes(s.toLowerCase()) || s.includes(courseCatalog.code)))
    );

    let cr = (courseCatalog.credits !== undefined && courseCatalog.credits !== null && !isNaN(courseCatalog.credits))
      ? Number(courseCatalog.credits)
      : 3;
    if (courseCatalog.code === 'CDC10010' || courseCatalog.code === 'EMT00010') {
      cr = 0;
    }

    const newCourseObj = {
      code: courseCatalog.code,
      name: courseCatalog.name,
      credits: cr,
      faculty: matchFaculty ? matchFaculty.name : 'Faculty Not Assigned'
    };

    const updated = [...currentSubjects, newCourseObj];
    updateDivisionSubjects(divName, updated);
    setAssignments(prev => ({ ...prev, [divName]: updated }));
    setSelectedNewCourse(prev => ({ ...prev, [divName]: '' }));
    showNotification(`Added ${courseCatalog.code} (${courseCatalog.name}) to class ${divName}.`);
  };

  // Remove subject from a specific division
  const handleRemoveSubject = (divName, courseCode) => {
    const currentSubjects = assignments[divName] || [];
    const courseToRemove = currentSubjects.find(c => c.code === courseCode);
    const updated = currentSubjects.filter(c => c.code !== courseCode);

    updateDivisionSubjects(divName, updated);
    setAssignments(prev => ({ ...prev, [divName]: updated }));
    showNotification(`Removed ${courseCode} from class ${divName}. Student dashboard updated.`);
  };

  // Change faculty instructor for a subject in a division
  const handleFacultyChange = (divName, courseCode, newFacultyName) => {
    const currentSubjects = assignments[divName] || [];
    const updated = currentSubjects.map(c => {
      if (c.code === courseCode) {
        return { ...c, faculty: newFacultyName };
      }
      return c;
    });

    updateDivisionSubjects(divName, updated);
    setAssignments(prev => ({ ...prev, [divName]: updated }));
    showNotification(`Updated faculty for ${courseCode} in ${divName} to ${newFacultyName}.`);
  };

  // Reset single division
  const handleResetSingleDivision = (divName) => {
    if (window.confirm(`Reset curriculum for ${divName} to institutional defaults?`)) {
      const updated = resetDivisionSubjects(divName);
      setAssignments(updated);
      showNotification(`Reset ${divName} to default institutional curriculum.`);
    }
  };

  // Reset all divisions
  const handleResetAll = () => {
    if (window.confirm(`Are you sure you want to reset ALL 32 divisions to institutional default subjects? Custom assignments will be restored to defaults.`)) {
      const updated = resetDivisionSubjects(null);
      setAssignments(updated);
      showNotification(`All 32 divisions reset to default institutional curriculum.`);
    }
  };

  // Handle Bulk Assign Submission
  const handleBulkSubmit = (e) => {
    e.preventDefault();
    if (bulkSelectedDivs.length === 0) {
      alert('Please select at least one class / division.');
      return;
    }
    if (bulkSelectedCourses.length === 0) {
      alert('Please select at least one subject to assign.');
      return;
    }

    const coursesToAssign = bulkSelectedCourses.map(code => {
      const match = allCourses.find(c => c.code === code);
      let cred = match && match.credits !== undefined && match.credits !== null && !isNaN(match.credits)
        ? Number(match.credits)
        : 3;
      if (code === 'CDC10010' || code === 'EMT00010') cred = 0;
      return {
        code,
        name: match ? match.name : code,
        credits: cred,
        faculty: 'Faculty Not Assigned'
      };
    });

    const updated = bulkAssignSubjectsToDivisions(bulkSelectedDivs, coursesToAssign, bulkMode);
    setAssignments(updated);
    setShowBulkModal(false);
    setBulkSelectedDivs([]);
    setBulkSelectedCourses([]);
    showNotification(`Successfully updated curriculum for ${bulkSelectedDivs.length} classes.`);
  };

  // Handle Copy Subjects
  const handleCopySubmit = (e) => {
    e.preventDefault();
    if (!copySourceDiv) return;
    if (copyTargetDivs.length === 0) {
      alert('Please select at least one destination class.');
      return;
    }

    const sourceSubjects = assignments[copySourceDiv] || [];
    const updated = bulkAssignSubjectsToDivisions(copyTargetDivs, sourceSubjects, 'replace');
    setAssignments(updated);
    setCopySourceDiv(null);
    setCopyTargetDivs([]);
    showNotification(`Copied ${sourceSubjects.length} subjects from ${copySourceDiv} to ${copyTargetDivs.length} classes.`);
  };

  return (
    <div className="space-y-6">
      {/* Top Header Banner */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
              <School className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Assign Subjects to Classes & Divisions
                </h3>
                <span className="text-xs bg-blue-100 text-blue-800 font-mono px-2 py-0.5 rounded-full font-bold">
                  Curriculum Distribution Control
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign First Year engineering subjects to classes and divisions. Only assigned subjects appear on student evaluation dashboards and calculate expected submissions for Course Coordinators.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => {
                setBulkSelectedDivs([]);
                setBulkSelectedCourses([]);
                setShowBulkModal(true);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Bulk Assign Subjects</span>
            </button>

            <button
              onClick={handleResetAll}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer border border-slate-300"
              title="Reset all 32 classes to institutional curriculum benchmark"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>Reset All Defaults</span>
            </button>
          </div>
        </div>

        {/* KPI Metric Summary Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Classes / Divisions
            </div>
            <div className="text-xl font-bold font-mono text-slate-800 mt-0.5">
              {allDivisions.length} Divisions
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">32 FY Engineering cohorts</div>
          </div>

          <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
              Active Subject Allocations
            </div>
            <div className="text-xl font-bold font-mono text-blue-700 mt-0.5">
              {totalAllocations} Enrolled Slots
            </div>
            <div className="text-[10px] text-blue-600 mt-0.5">Active across all classes</div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              Average Subjects / Class
            </div>
            <div className="text-xl font-bold font-mono text-emerald-700 mt-0.5">
              {avgSubjects} Subjects
            </div>
            <div className="text-[10px] text-emerald-600 mt-0.5">Calculated per division</div>
          </div>

          <div className="bg-purple-50/70 border border-purple-200 rounded-lg p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-purple-800">
              Catalog Courses Available
            </div>
            <div className="text-xl font-bold font-mono text-purple-700 mt-0.5">
              {allCourses.length} Subjects
            </div>
            <div className="text-[10px] text-purple-600 mt-0.5">First Year curriculum pool</div>
          </div>
        </div>

        {/* Real-time Toast Alert */}
        {msg && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2 shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{msg}</span>
            </div>
            <span className="text-[11px] text-emerald-700 font-normal">Live Synced with Student & Coordinator Dashboards ✓</span>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          {/* Department Chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-slate-700 mr-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              <span>Department:</span>
            </span>
            {[
              { id: 'ALL', label: `All (${allDivisions.length})` },
              { id: 'CSE', label: 'Computer Science (14)' },
              { id: 'ECE', label: 'ECE & VLSI (6)' },
              { id: 'MECH', label: 'Mechanical & Robotics (5)' },
              { id: 'CIVIL', label: 'Civil (2)' },
              { id: 'BIO_CHEM', label: 'Chem / Bio / Materials (5)' }
            ].map(dept => (
              <button
                key={dept.id}
                onClick={() => setDeptFilter(dept.id)}
                className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  deptFilter === dept.id
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {dept.label}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search class (e.g. 14, CSE, ECE)..."
              className="w-full text-xs pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-600"
            />
            {search && (
              <button 
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Grid of Division Assignment Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {filteredDivisions.map((divName) => {
          const subjects = assignments[divName] || [];
          const studentCount = studentCountMap[divName] || 0;
          const deptName = getDepartmentForDivision(divName);
          const assignedCodes = new Set(subjects.map(s => s.code));
          const availableToAdd = allCourses.filter(c => !assignedCodes.has(c.code));

          return (
            <div 
              key={divName}
              className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden flex flex-col justify-between hover:border-slate-300 transition"
            >
              {/* Card Header */}
              <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-300 shadow-2xs">
                      {divName}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      {deptName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                    <span className="flex items-center gap-1 font-medium">
                      <Users className="w-3 h-3 text-slate-400" />
                      <span>{studentCount} Enrolled Students</span>
                    </span>
                    <span>•</span>
                    <span className="text-blue-700 font-bold">
                      {subjects.length} Subjects Assigned
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 self-start sm:self-auto">
                  <button
                    onClick={() => {
                      setCopySourceDiv(divName);
                      setCopyTargetDivs([]);
                    }}
                    className="text-[11px] font-semibold text-slate-600 hover:text-blue-700 bg-white hover:bg-blue-50 px-2.5 py-1 rounded border border-slate-200 transition flex items-center gap-1 cursor-pointer"
                    title={`Copy curriculum of ${divName} to other divisions`}
                  >
                    <Copy className="w-3 h-3 text-slate-400" />
                    <span>Copy to...</span>
                  </button>

                  <button
                    onClick={() => handleResetSingleDivision(divName)}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-100 p-1 rounded border border-slate-200 transition cursor-pointer"
                    title={`Reset ${divName} to institutional default subjects`}
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Assigned Subjects Table / List */}
              <div className="p-4 flex-1 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                  <span>Enrolled Coursework ({subjects.length})</span>
                  <span className="text-slate-400 font-normal">Visible on Student Feedback Dashboard</span>
                </div>

                {subjects.length === 0 ? (
                  <div className="p-5 border border-dashed border-rose-200 bg-rose-50/40 rounded-lg text-center space-y-1">
                    <AlertCircle className="w-5 h-5 text-rose-500 mx-auto" />
                    <div className="text-xs font-bold text-rose-800">No Subjects Assigned</div>
                    <p className="text-[11px] text-rose-600 max-w-xs mx-auto">
                      Students in this class currently have 0 subjects visible on their evaluation dashboard.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {subjects.map((sub, idx) => (
                      <div
                        key={sub.code}
                        className="p-2.5 bg-slate-50/80 hover:bg-slate-100/80 border border-slate-200 rounded-lg flex items-center justify-between gap-3 text-xs transition"
                      >
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-blue-700 bg-white px-1.5 py-0.5 rounded border border-blue-200 text-[11px]">
                              {sub.code}
                            </span>
                            <span className="font-bold text-slate-900 truncate">
                              {sub.name}
                            </span>
                            <span className="text-[10px] font-semibold bg-slate-200/80 text-slate-700 px-1.5 py-0.2 rounded font-mono">
                              {sub.credits} Cr
                            </span>
                          </div>

                          {/* Faculty Assignment Dropdown */}
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                            <User className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="text-slate-500 shrink-0">Faculty:</span>
                            <select
                              value={sub.faculty || 'Faculty Not Assigned'}
                              onChange={(e) => handleFacultyChange(divName, sub.code, e.target.value)}
                              className="text-[11px] font-medium py-0.5 px-1.5 border border-slate-300 rounded bg-white text-slate-800 max-w-[210px] truncate"
                            >
                              <option value="Faculty Not Assigned">Faculty Not Assigned</option>
                              {allFaculty.map(f => (
                                <option key={f.id || f.name} value={f.name}>
                                  {f.name} {f.role === 'Course Coordinator' ? '(Coordinator)' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Remove Subject Button */}
                        <button
                          onClick={() => handleRemoveSubject(divName, sub.code)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer shrink-0"
                          title={`Remove ${sub.code} from ${divName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Subject to Division Footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center gap-2">
                <select
                  value={selectedNewCourse[divName] || ''}
                  onChange={(e) => setSelectedNewCourse(prev => ({ ...prev, [divName]: e.target.value }))}
                  className="text-xs py-1.5 px-2.5 border border-slate-300 rounded-lg bg-white flex-1 focus:ring-1 focus:ring-blue-600 font-medium"
                >
                  <option value="">-- Select Subject to Add ({availableToAdd.length} available) --</option>
                  {availableToAdd.map(c => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name} ({c.credits} Cr)
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => handleAddSubjectToDivision(divName)}
                  disabled={!selectedNewCourse[divName]}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg transition flex items-center gap-1 cursor-pointer ${
                    selectedNewCourse[divName]
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Subject</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* MODAL 1: BULK ASSIGN SUBJECTS */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-3xl overflow-hidden animate-in fade-in max-h-[90vh] flex flex-col">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-400" />
                <h4 className="font-bold text-sm">Bulk Assign Subjects to Multiple Classes</h4>
              </div>
              <button 
                onClick={() => setShowBulkModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-md transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBulkSubmit} className="p-5 overflow-y-auto space-y-5 text-xs flex-1">
              {/* Step 1: Select Target Divisions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    Step 1: Select Target Classes / Divisions ({bulkSelectedDivs.length} Selected)
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBulkSelectedDivs([...allDivisions])}
                      className="text-blue-600 hover:underline font-semibold"
                    >
                      Select All 32
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setBulkSelectedDivs(allDivisions.filter(d => d.includes('CSE')))}
                      className="text-blue-600 hover:underline font-semibold"
                    >
                      All CSE (14)
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setBulkSelectedDivs([])}
                      className="text-slate-500 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-40 overflow-y-auto border border-slate-200 p-2.5 rounded-lg bg-slate-50">
                  {allDivisions.map(div => {
                    const isChecked = bulkSelectedDivs.includes(div);
                    return (
                      <label 
                        key={div}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer select-none text-[11px] ${
                          isChecked ? 'bg-blue-100/70 font-bold text-blue-900' : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setBulkSelectedDivs(prev => [...prev, div]);
                            } else {
                              setBulkSelectedDivs(prev => prev.filter(d => d !== div));
                            }
                          }}
                          className="w-3.5 h-3.5 text-blue-600 rounded"
                        />
                        <span className="font-mono">{div.split(' - ')[0]}</span>
                        <span className="truncate">{div.split(' - ')[1] || div}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Select Subjects to Assign */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    Step 2: Select Subjects to Assign ({bulkSelectedCourses.length} Selected)
                  </label>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedCourses([])}
                    className="text-slate-500 hover:underline text-[11px]"
                  >
                    Clear Subjects
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto border border-slate-200 p-2.5 rounded-lg bg-slate-50">
                  {allCourses.map(course => {
                    const isChecked = bulkSelectedCourses.includes(course.code);
                    return (
                      <label 
                        key={course.code}
                        className={`flex items-center gap-2.5 p-2 rounded border cursor-pointer select-none text-xs ${
                          isChecked ? 'bg-blue-50 border-blue-300 font-bold text-blue-900' : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setBulkSelectedCourses(prev => [...prev, course.code]);
                            } else {
                              setBulkSelectedCourses(prev => prev.filter(c => c !== course.code));
                            }
                          }}
                          className="w-4 h-4 text-blue-600 rounded"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-blue-700 text-[11px] font-bold">{course.code}</span>
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-1 rounded">{course.credits} Cr</span>
                          </div>
                          <div className="truncate text-slate-700">{course.name}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Assignment Mode */}
              <div className="space-y-2">
                <label className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  Step 3: Assignment Operation
                </label>
                <div className="flex items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                    <input
                      type="radio"
                      name="bulkMode"
                      value="replace"
                      checked={bulkMode === 'replace'}
                      onChange={() => setBulkMode('replace')}
                      className="text-blue-600"
                    />
                    <span>Replace existing subjects (Set exact curriculum for selected classes)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                    <input
                      type="radio"
                      name="bulkMode"
                      value="add"
                      checked={bulkMode === 'add'}
                      onChange={() => setBulkMode('add')}
                      className="text-blue-600"
                    />
                    <span>Append / Add to existing subjects</span>
                  </label>
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkSelectedDivs.length === 0 || bulkSelectedCourses.length === 0}
                  className={`px-4 py-2 rounded-lg font-bold text-white transition ${
                    bulkSelectedDivs.length > 0 && bulkSelectedCourses.length > 0
                      ? 'bg-blue-600 hover:bg-blue-700 cursor-pointer shadow-xs'
                      : 'bg-slate-300 cursor-not-allowed'
                  }`}
                >
                  Apply to {bulkSelectedDivs.length} Classes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: COPY SUBJECTS TO OTHER CLASSES */}
      {copySourceDiv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Copy className="w-4 h-4 text-blue-400" />
                <h4 className="font-bold text-sm">Copy Curriculum from {copySourceDiv}</h4>
              </div>
              <button 
                onClick={() => setCopySourceDiv(null)}
                className="text-slate-400 hover:text-white p-1 rounded-md transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCopySubmit} className="p-5 space-y-4 text-xs">
              <div>
                <p className="text-slate-600">
                  Copying <strong>{(assignments[copySourceDiv] || []).length} subjects</strong> ({assignments[copySourceDiv]?.map(s => s.code).join(', ')}) from <strong>{copySourceDiv}</strong> to the following destination classes:
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700 uppercase">Select Target Divisions:</span>
                  <button
                    type="button"
                    onClick={() => setCopyTargetDivs(allDivisions.filter(d => d !== copySourceDiv))}
                    className="text-blue-600 hover:underline font-semibold"
                  >
                    Select All Others
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto border border-slate-200 p-2 rounded-lg bg-slate-50">
                  {allDivisions.filter(d => d !== copySourceDiv).map(div => {
                    const isChecked = copyTargetDivs.includes(div);
                    return (
                      <label 
                        key={div}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer select-none text-[11px] ${
                          isChecked ? 'bg-blue-100/80 font-bold text-blue-900' : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setCopyTargetDivs(prev => [...prev, div]);
                            } else {
                              setCopyTargetDivs(prev => prev.filter(d => d !== div));
                            }
                          }}
                          className="w-3.5 h-3.5 text-blue-600 rounded"
                        />
                        <span className="truncate">{div}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCopySourceDiv(null)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={copyTargetDivs.length === 0}
                  className={`px-4 py-1.5 rounded-lg font-bold text-white transition ${
                    copyTargetDivs.length > 0
                      ? 'bg-blue-600 hover:bg-blue-700 cursor-pointer shadow-xs'
                      : 'bg-slate-300 cursor-not-allowed'
                  }`}
                >
                  Copy to {copyTargetDivs.length} Classes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}