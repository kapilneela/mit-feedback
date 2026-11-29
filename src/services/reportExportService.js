import * as XLSX from 'xlsx';
import {
  getAllStudentsList,
  getAllFeedbackResponses,
  getCoursesForDivision,
  getAllQuestionsForSubject,
  isCoordinatorSubject,
  getQuestionInfo,
  getAllFacultyAllocations,
  ALL_DIVISIONS
} from './dataService';

/**
 * Sanitize Excel sheet name:
 * - Max 31 characters
 * - No invalid characters: \ / ? * [ ] :
 * - Must be unique within workbook
 */
function sanitizeSheetName(name, existingNames = new Set()) {
  let clean = (name || 'Sheet')
    .replace(/[\\/?*\[\]:]/g, ' ')
    .trim()
    .slice(0, 31);
  if (!clean) clean = 'Sheet';

  let unique = clean;
  let counter = 1;
  while (existingNames.has(unique.toLowerCase())) {
    const suffix = `_${counter}`;
    unique = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  existingNames.add(unique.toLowerCase());
  return unique;
}

/**
 * Compute average numeric rating for a submission
 */
function computeAverageRating(ratings) {
  if (!ratings || typeof ratings !== 'object') return null;
  const values = Object.values(ratings)
    .map(Number)
    .filter(n => !isNaN(n) && n > 0 && n <= 5);
  if (values.length === 0) return null;
  const sum = values.reduce((acc, curr) => acc + curr, 0);
  return (sum / values.length).toFixed(1);
}

/**
 * Generates and downloads the comprehensive multi-sheet Excel report for Course Coordinators:
 * - Sheet 1: Summary Overview (Participation, Division-wise completion %, Parameter Averages)
 * - Sheet 2: All Students Master (Consolidated list across all assigned divisions)
 * - Sheet 3..N: Dedicated Sheet for EACH individual division with all student details,
 *               mandatory CO confirmation, and student answers for all questions accordingly.
 */
export async function downloadCoordinatorExcelReport({ coordinator, data }) {
  if (!coordinator || !data) {
    throw new Error('Coordinator and dashboard data are required to generate report.');
  }

  const allFaculty = getAllFacultyAllocations();
  const allStudents = getAllStudentsList();
  const allResponses = getAllFeedbackResponses();

  // Determine coordinator assigned divisions
  const rawAssignedDivs = data.assignedDivisions || coordinator.assignedDivisions || [];
  const assignedDivisions = rawAssignedDivs.includes('All Divisions')
    ? ALL_DIVISIONS
    : (rawAssignedDivs.length > 0 ? rawAssignedDivs : ALL_DIVISIONS);

  // Determine coordinator assigned subjects
  const assignedSubjects = (data.assignedSubjects && data.assignedSubjects.length > 0)
    ? data.assignedSubjects
    : (coordinator.subjects && coordinator.subjects.length > 0 ? coordinator.subjects : ['Assigned Course']);
  const primarySubjectCode = assignedSubjects[0] || '';

  // Retrieve all configured questions for this course (institutional + coordinator subject-specific)
  const allCourseQuestions = getAllQuestionsForSubject(primarySubjectCode);

  // Fast response lookup: Map( studentPrn -> Map( courseCode -> response ) )
  const responseLookup = new Map();
  allResponses.forEach(r => {
    if (!responseLookup.has(r.studentPrn)) {
      responseLookup.set(r.studentPrn, new Map());
    }
    // Key by uppercase code
    const cCode = (r.courseCode || '').toUpperCase();
    responseLookup.get(r.studentPrn).set(cCode, r);
  });

  // Create new Workbook
  const workbook = XLSX.utils.book_new();
  const usedSheetNames = new Set();

  // ==========================================
  // 1. SHEET: SUMMARY OVERVIEW
  // ==========================================
  const summaryRows = [
    ['Dr. Vishwanath Karad MIT World Peace University, Pune'],
    ['Faculty of Engineering & Technology — End-Course Student Feedback Report'],
    [''],
    ['Course Coordinator:', coordinator.name || 'Coordinator', 'Department:', coordinator.department || 'Engineering'],
    ['Official Email:', coordinator.email || '-', 'Report Generated:', new Date().toLocaleString()],
    ['Assigned Course(s):', assignedSubjects.join(', '), 'Total Assigned Divisions:', assignedDivisions.length],
    ['Total Enrolled Students:', data.totalEnrolledStudents || 0, 'Overall Feedback Rate:', `${data.overallCompletionPercentage || 0}%`],
    [''],
    ['--- DIVISION-WISE PARTICIPATION & COMPLETION SUMMARY ---'],
    [
      'Sr. No.',
      'Division',
      'Branch',
      'Total Students',
      'Expected Submissions',
      'Actual Submissions',
      'Pending Submissions',
      'Completion Rate (%)',
      'Participation Rate (%)'
    ]
  ];

  let totalStudentsSum = 0;
  let totalExpectedSum = 0;
  let totalActualSum = 0;

  (data.divisionStats || []).forEach((d, idx) => {
    const pending = Math.max(0, d.expectedSubmissions - d.actualSubmissions);
    totalStudentsSum += d.totalStudents || 0;
    totalExpectedSum += d.expectedSubmissions || 0;
    totalActualSum += d.actualSubmissions || 0;

    summaryRows.push([
      idx + 1,
      d.division,
      d.branch || 'Engineering',
      d.totalStudents,
      d.expectedSubmissions,
      d.actualSubmissions,
      pending,
      `${d.completionPercent}%`,
      `${d.studentParticipationPercent}%`
    ]);
  });

  const totalPendingSum = Math.max(0, totalExpectedSum - totalActualSum);
  const totalCompletionPercent = totalExpectedSum > 0 ? Math.round((totalActualSum / totalExpectedSum) * 100) : 0;
  const totalParticipationPercent = totalStudentsSum > 0 ? Math.round((totalActualSum / totalStudentsSum) * 100) : 0;

  summaryRows.push([
    'TOTAL',
    'All Assigned Divisions',
    '-',
    totalStudentsSum,
    totalExpectedSum,
    totalActualSum,
    totalPendingSum,
    `${totalCompletionPercent}%`,
    `${totalParticipationPercent}%`
  ]);

  summaryRows.push(['']);
  summaryRows.push(['--- EVALUATION PARAMETER RATINGS BREAKDOWN ---']);
  summaryRows.push([
    'Sr. No.',
    'Category',
    'Evaluation Parameter / Question Prompt',
    'Question Type',
    'Average Rating (out of 5.0)',
    'Responses Received'
  ]);

  (data.parameterAverages || []).forEach((param, pIdx) => {
    summaryRows.push([
      pIdx + 1,
      param.category || 'General Experience',
      param.text || param.name || `Parameter ${pIdx + 1}`,
      'Rating (1 to 5 Stars)',
      `${param.average} / 5.0`,
      param.count || data.totalActualSubmissions || 0
    ]);
  });

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 8 },
    { wch: 22 },
    { wch: 32 },
    { wch: 16 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 }
  ];
  const summarySheetName = sanitizeSheetName('Summary Overview', usedSheetNames);
  XLSX.utils.book_append_sheet(workbook, wsSummary, summarySheetName);

  // ==========================================
  // HELPER: BUILD TABLE HEADERS & ROWS FOR A SET OF STUDENTS
  // ==========================================
  const buildDivisionSheetData = (divisionName, studentsInDiv) => {
    const divCourses = getCoursesForDivision(divisionName, allFaculty);
    const coordCourses = divCourses.filter(c => isCoordinatorSubject(c.code, c.name, c.faculty, coordinator));
    const effectiveCourse = coordCourses[0] || {
      code: primarySubjectCode || 'COURSE',
      name: assignedSubjects[0] || 'Course',
      faculty: coordinator.name
    };

    // Retrieve questions for this specific course
    const questions = getAllQuestionsForSubject(effectiveCourse.code, effectiveCourse.name);

    // Build Table Header Row
    const headerRow = [
      'Sr. No.',
      'PRN',
      'Student Name',
      'Branch',
      'Division',
      'Batch',
      'Official Email',
      'Course Code',
      'Course Name',
      'Faculty Instructor',
      'Feedback Status',
      'Submission Timestamp',
      'Overall Rating (out of 5.0)',
      'CO & Objectives Confirmed'
    ];

    // Add each question prompt as column header
    questions.forEach((q, qIdx) => {
      const typeLabel = q.type === 'text' ? 'Text' : '1-5 Stars';
      const prompt = (q.text || q.question || `Question ${qIdx + 1}`).trim();
      headerRow.push(`Q${qIdx + 1} [${q.category || 'General'}] (${typeLabel}): ${prompt}`);
    });

    // Add final comments column
    headerRow.push('Student Written Comments / Feedback Remarks');

    // Build Student Data Rows
    const dataRows = [];
    let divSubmittedCount = 0;

    studentsInDiv.forEach((student, sIdx) => {
      // Find submission for coordinator's course
      const studentMap = responseLookup.get(student.prn);
      let submission = null;
      if (studentMap) {
        submission = studentMap.get((effectiveCourse.code || '').toUpperCase()) || null;
        if (!submission) {
          // Fallback search matching coordinator course name or code
          for (const sub of studentMap.values()) {
            if (isCoordinatorSubject(sub.courseCode, sub.courseName, sub.faculty, coordinator)) {
              submission = sub;
              break;
            }
          }
        }
      }

      const isSubmitted = Boolean(submission);
      if (isSubmitted) divSubmittedCount++;

      const avgRating = isSubmitted ? computeAverageRating(submission.ratings) : null;
      const formattedAvg = avgRating !== null ? `${avgRating} / 5.0` : (isSubmitted ? '5.0 / 5.0' : '-');
      const submittedAtFormatted = isSubmitted && submission.submittedAt
        ? new Date(submission.submittedAt).toLocaleString()
        : (isSubmitted ? 'Recorded' : 'Pending');

      const row = [
        sIdx + 1,
        student.prn,
        student.name,
        student.branch || 'B.Tech Engineering',
        student.division,
        student.batch ? `Batch ${student.batch}` : 'Batch 1',
        student.email || `${student.prn}@mitwpu.edu.in`,
        effectiveCourse.code,
        effectiveCourse.name,
        effectiveCourse.faculty || coordinator.name || 'Faculty Not Assigned',
        isSubmitted ? 'Submitted' : 'Pending',
        submittedAtFormatted,
        formattedAvg,
        isSubmitted ? 'Yes (Confirmed)' : 'Pending'
      ];

      // Add student answer for each question
      questions.forEach(q => {
        if (!isSubmitted || !submission) {
          row.push('Pending');
          return;
        }

        const qId = q.id;
        const qIdLower = (qId || '').toLowerCase();
        let answer = '-';

        // Check ratings map
        if (submission.ratings && (submission.ratings[qId] !== undefined || submission.ratings[qIdLower] !== undefined)) {
          const val = submission.ratings[qId] !== undefined ? submission.ratings[qId] : submission.ratings[qIdLower];
          answer = Number(val);
        } else if (submission.textAnswers && (submission.textAnswers[qId] !== undefined || submission.textAnswers[qIdLower] !== undefined)) {
          const val = submission.textAnswers[qId] !== undefined ? submission.textAnswers[qId] : submission.textAnswers[qIdLower];
          answer = typeof val === 'string' ? val.trim() : String(val);
        } else if (q.type === 'text') {
          answer = submission.comment ? submission.comment.trim() : '-';
        }

        row.push(answer !== '' && answer !== null && answer !== undefined ? answer : '-');
      });

      // Add overall comment
      row.push(isSubmitted && submission?.comment ? submission.comment.trim() : '-');
      dataRows.push(row);
    });

    // Top Metadata Header Rows
    const titleRows = [
      ['Dr. Vishwanath Karad MIT World Peace University, Pune'],
      [`End-Course Student Feedback & Evaluation — Division: ${divisionName}`],
      [
        'Course:',
        `${effectiveCourse.code} — ${effectiveCourse.name}`,
        'Faculty Instructor:',
        effectiveCourse.faculty || coordinator.name || 'Faculty Not Assigned',
        'Coordinator:',
        coordinator.name
      ],
      [
        'Total Students:',
        studentsInDiv.length,
        'Submitted:',
        divSubmittedCount,
        'Pending:',
        studentsInDiv.length - divSubmittedCount,
        'Completion Rate:',
        `${studentsInDiv.length > 0 ? Math.round((divSubmittedCount / studentsInDiv.length) * 100) : 0}%`
      ],
      [''] // Blank separator
    ];

    const fullSheetRows = [...titleRows, headerRow, ...dataRows];
    const ws = XLSX.utils.aoa_to_sheet(fullSheetRows);

    // Apply Column Widths
    const colWidths = [
      { wch: 8 },  // Sr. No.
      { wch: 15 }, // PRN
      { wch: 26 }, // Name
      { wch: 30 }, // Branch
      { wch: 14 }, // Division
      { wch: 10 }, // Batch
      { wch: 26 }, // Email
      { wch: 14 }, // Course Code
      { wch: 28 }, // Course Name
      { wch: 24 }, // Faculty Instructor
      { wch: 14 }, // Status
      { wch: 22 }, // Submission Date
      { wch: 16 }, // Avg Rating
      { wch: 22 }  // CO Confirmed
    ];

    questions.forEach(q => {
      const qText = q.text || q.question || '';
      colWidths.push({ wch: Math.min(50, Math.max(25, qText.length + 4)) });
    });
    colWidths.push({ wch: 45 }); // Comments
    ws['!cols'] = colWidths;

    return { ws, totalStudents: studentsInDiv.length, submittedCount: divSubmittedCount };
  };

  // ==========================================
  // 2. SHEETS FOR EACH INDIVIDUAL DIVISION
  // ==========================================
  let totalDivSheetsCreated = 0;

  assignedDivisions.forEach(divName => {
    const studentsInDiv = allStudents.filter(s => s.division === divName);
    // Even if 0 students, create sheet so coordinator has full visibility for every assigned division
    const { ws } = buildDivisionSheetData(divName, studentsInDiv);
    const sheetName = sanitizeSheetName(divName, usedSheetNames);
    XLSX.utils.book_append_sheet(workbook, ws, sheetName);
    totalDivSheetsCreated++;
  });

  // ==========================================
  // 3. SHEET: ALL STUDENTS (CONSOLIDATED MASTER)
  // ==========================================
  const assignedDivisionsSet = new Set(assignedDivisions);
  const allAssignedStudents = allStudents.filter(s => assignedDivisionsSet.has(s.division));
  if (allAssignedStudents.length > 0 && assignedDivisions.length > 1) {
    const { ws: wsMaster } = buildDivisionSheetData('All Assigned Divisions', allAssignedStudents);
    const masterSheetName = sanitizeSheetName('All Students Master', usedSheetNames);
    XLSX.utils.book_append_sheet(workbook, wsMaster, masterSheetName);
  }

  // ==========================================
  // 4. TRIGGER BROWSER DOWNLOAD VIA BLOB
  // ==========================================
  const sanitizedCoordName = (coordinator.name || 'Coordinator').replace(/[^a-zA-Z0-9]/g, '_');
  const sanitizedSubject = (primarySubjectCode || 'Subject').replace(/[^a-zA-Z0-9]/g, '_');
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `MITWPU_Feedback_Report_${sanitizedSubject}_${sanitizedCoordName}_${dateStr}.xlsx`;

  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    filename,
    totalDivisions: totalDivSheetsCreated,
    totalStudents: allAssignedStudents.length
  };
}
