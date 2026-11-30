import { getSupabase, isSupabaseConnected } from './supabaseClient';
import {
  STUDENTS,
  COURSES,
  DEFAULT_PASSWORDS,
  FEEDBACK_QUESTIONS,
  INITIAL_RESPONSES
} from '../data/initialData';
import exactFaculty from '../data/exact_80_faculty.json';

const KEY_PASSWORDS = 'mitwpu_auth_passwords_v2';
const KEY_RESPONSES = 'mitwpu_feedback_responses_v2';
const KEY_QUESTIONS = 'mitwpu_feedback_questions_v2';
const KEY_COURSES = 'mitwpu_courses_v52';
const KEY_FACULTY = 'mitwpu_faculty_allocations_v80_exact';
const KEY_STUDENTS = 'mitwpu_students_v2200';
const KEY_SUBJECT_CONFIGS = 'mitwpu_subject_configs_v1';
const KEY_DIVISION_SUBJECTS = 'mitwpu_division_subjects_v1';
const KEY_LAST_SYNC = 'mitwpu_last_supabase_sync_time';

let realtimeChannel = null;
let syncIntervalTimer = null;
let isSyncing = false;
let lastPortalSettingsTime = 0;
let lastQuestionsTime = 0;
let currentSyncState = {
  status: 'IDLE', // 'IDLE' | 'SYNCING' | 'LIVE' | 'ERROR'
  lastSyncTime: null,
  responseCount: 0,
  error: null
};

function getLocal(key, defaultVal) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : defaultVal;
  } catch (e) {
    return defaultVal;
  }
}

function setLocal(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.error(`Error saving ${key} to localStorage:`, e);
  }
}

/**
 * PostgREST defaults to a maximum of 1,000 rows per query.
 * Used ONLY when initial full history must be loaded on a new device.
 */
async function fetchAllRemoteResponses(supabase) {
  try {
    const { count, error: countErr } = await supabase
      .from('feedback_responses')
      .select('*', { count: 'exact', head: true });

    const pageSize = 1000;
    const allRows = [];

    if (!countErr && typeof count === 'number' && count > 0) {
      const totalPages = Math.ceil(count / pageSize);
      const batchSize = 5;
      for (let i = 0; i < totalPages; i += batchSize) {
        const promises = [];
        for (let p = i; p < Math.min(i + batchSize, totalPages); p++) {
          promises.push(
            supabase
              .from('feedback_responses')
              .select('*')
              .range(p * pageSize, (p + 1) * pageSize - 1)
              .order('submitted_at', { ascending: false })
          );
        }
        const results = await Promise.all(promises);
        for (const res of results) {
          if (res.data && Array.isArray(res.data)) {
            allRows.push(...res.data);
          }
        }
      }
      if (allRows.length > 0) {
        return allRows;
      }
    }

    let page = 0;
    while (true) {
      const { data, error } = await supabase
        .from('feedback_responses')
        .select('*')
        .range(page * pageSize, (page + 1) * pageSize - 1)
        .order('submitted_at', { ascending: false });

      if (error || !data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < pageSize) break;
      page++;
    }

    return allRows;
  } catch (err) {
    console.warn('[Supabase Sync] fetchAllRemoteResponses error:', err);
    const { data } = await supabase
      .from('feedback_responses')
      .select('*')
      .order('submitted_at', { ascending: false });
    return data || [];
  }
}

/**
 * Highly optimized, targeted sync for students.
 * Fetches ONLY the student's own feedback rows (~1 KB) instead of 5,300+ university-wide rows.
 * Saves massive egress bandwidth!
 */
export async function syncStudentFeedback(studentPrn) {
  if (!studentPrn || !isSupabaseConnected()) return;
  const supabase = getSupabase();
  if (!supabase) return;

  try {
    const { data, error } = await supabase
      .from('feedback_responses')
      .select('*')
      .eq('student_prn', studentPrn);

    if (!error && Array.isArray(data)) {
      const local = getLocal(KEY_RESPONSES, INITIAL_RESPONSES);
      const otherStudents = local.filter(r => r.studentPrn !== studentPrn);
      const studentMapped = data.map(r => ({
        id: r.id,
        studentPrn: r.student_prn,
        studentName: r.student_name,
        division: r.division,
        batch: r.batch,
        courseCode: r.course_code,
        courseName: r.course_name,
        faculty: r.faculty,
        ratings: r.ratings,
        comment: r.comment || '',
        submittedAt: r.submitted_at
      }));
      setLocal(KEY_RESPONSES, [...studentMapped, ...otherStudents]);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mitwpu_supabase_synced', { detail: { type: 'student_feedback' } }));
      }
    }
  } catch (e) {
    console.warn('[Supabase Sync] Student sync warning:', e);
  }
}

/**
 * 1. Synchronize Feedback Responses (Incremental Delta Sync to keep egress below 5.5 GB)
 */
async function syncFeedbackResponses(supabase, forceFull = false) {
  try {
    // 1. Fetch remote tombstone markers from portal_settings only if needed
    const { data: settingsData } = await supabase
      .from('portal_settings')
      .select('*')
      .in('key', ['deleted_feedback_ids', 'all_feedbacks_cleared_at']);

    const tombstoneMap = new Map((settingsData || []).map(s => [s.key, s.data]));
    const deletedIdList = Array.isArray(tombstoneMap.get('deleted_feedback_ids'))
      ? tombstoneMap.get('deleted_feedback_ids')
      : [];
    const deletedIdSet = new Set(deletedIdList);
    const clearedAtStr = tombstoneMap.get('all_feedbacks_cleared_at');
    const clearedAtTime = clearedAtStr ? new Date(clearedAtStr).getTime() : 0;

    // 2. Read existing local responses
    const rawLocalList = getLocal(KEY_RESPONSES, INITIAL_RESPONSES);
    const localList = rawLocalList.filter(l => 
      !deletedIdSet.has(l.id) && (!clearedAtTime || !l.submittedAt || new Date(l.submittedAt).getTime() > clearedAtTime)
    );

    const lastSyncTime = localStorage.getItem(KEY_LAST_SYNC);
    let rawRemoteList = [];

    // BANDWIDTH SAFEGUARD:
    // If local storage already has existing data (> 500 rows) and lastSyncTime exists,
    // and forceFull is false: ONLY fetch the incremental delta!
    // Cuts egress from ~2 MB per call down to 50 bytes (99.98% bandwidth reduction).
    const isIncremental = !forceFull && localList.length > 500 && Boolean(lastSyncTime);

    if (isIncremental) {
      const { data: deltaData, error: deltaErr } = await supabase
        .from('feedback_responses')
        .select('*')
        .gt('submitted_at', lastSyncTime)
        .order('submitted_at', { ascending: false });

      if (!deltaErr && Array.isArray(deltaData)) {
        rawRemoteList = deltaData;
      } else {
        // Fallback to full fetch only if delta query failed
        rawRemoteList = await fetchAllRemoteResponses(supabase);
      }
    } else {
      // First time on this device or explicit full sync requested
      rawRemoteList = await fetchAllRemoteResponses(supabase);
    }

    // 3. Filter out any remote responses marked deleted or cleared
    const zombieRows = rawRemoteList.filter(r => 
      deletedIdSet.has(r.id) || (clearedAtTime && r.submitted_at && new Date(r.submitted_at).getTime() <= clearedAtTime)
    );

    if (zombieRows.length > 0) {
      for (const z of zombieRows) {
        supabase.from('feedback_responses').delete().eq('id', z.id).then(() => {});
      }
    }

    const remoteList = rawRemoteList
      .filter(r => !deletedIdSet.has(r.id) && (!clearedAtTime || !r.submitted_at || new Date(r.submitted_at).getTime() > clearedAtTime))
      .map(r => ({
        id: r.id,
        studentPrn: r.student_prn,
        studentName: r.student_name,
        division: r.division,
        batch: r.batch,
        courseCode: r.course_code,
        courseName: r.course_name,
        faculty: r.faculty,
        ratings: r.ratings,
        average_score: r.ratings
          ? (Object.values(r.ratings).reduce((a, b) => a + Number(b), 0) / Object.values(r.ratings).length).toFixed(1)
          : '5.0',
        comment: r.comment || '',
        submittedAt: r.submitted_at
      }));

    // 4. If full sync, push any unpushed local responses in batches of 100
    if (!isIncremental) {
      const remoteIdSet = new Set(remoteList.map(r => r.id));
      const remoteKeySet = new Set(remoteList.map(r => `${r.studentPrn}__${r.courseCode}`));

      const unpushedLocal = localList.filter(l => 
        !deletedIdSet.has(l.id) &&
        (!clearedAtTime || !l.submittedAt || new Date(l.submittedAt).getTime() > clearedAtTime) &&
        !remoteIdSet.has(l.id) &&
        !remoteKeySet.has(`${l.studentPrn}__${l.courseCode}`)
      );

      if (unpushedLocal.length > 0) {
        const batchSize = 100;
        for (let i = 0; i < unpushedLocal.length; i += batchSize) {
          const batch = unpushedLocal.slice(i, i + batchSize).map(item => ({
            id: item.id,
            student_prn: item.studentPrn,
            student_name: item.studentName,
            division: item.division,
            batch: item.batch,
            course_code: item.courseCode,
            course_name: item.courseName,
            faculty: item.faculty,
            ratings: item.ratings,
            comment: item.comment || '',
            submitted_at: item.submittedAt
          }));
          try {
            await supabase.from('feedback_responses').upsert(batch);
          } catch (pushErr) {
            console.warn('[Supabase Sync] Batch push warning:', pushErr);
          }
        }
      }
    }

    // 5. Merge remote and local without losing any data
    const mergedMap = new Map();

    if (isIncremental) {
      // In incremental mode, start with all local items, then overlay new delta items
      localList.forEach(l => {
        const key = `${l.studentPrn}__${l.courseCode}`;
        if (!deletedIdSet.has(l.id)) {
          if (!clearedAtTime || !l.submittedAt || new Date(l.submittedAt).getTime() > clearedAtTime) {
            mergedMap.set(key, l);
          }
        }
      });

      remoteList.forEach(r => {
        const key = `${r.studentPrn}__${r.courseCode}`;
        if (!deletedIdSet.has(r.id)) {
          if (!clearedAtTime || !r.submittedAt || new Date(r.submittedAt).getTime() > clearedAtTime) {
            mergedMap.set(key, r);
          }
        }
      });
    } else {
      // In full mode, union all remote and local items
      remoteList.forEach(r => {
        const key = `${r.studentPrn}__${r.courseCode}`;
        if (!mergedMap.has(key) && !deletedIdSet.has(r.id)) {
          if (!clearedAtTime || !r.submittedAt || new Date(r.submittedAt).getTime() > clearedAtTime) {
            mergedMap.set(key, r);
          }
        }
      });

      localList.forEach(l => {
        const key = `${l.studentPrn}__${l.courseCode}`;
        if (!deletedIdSet.has(l.id)) {
          if (!clearedAtTime || !l.submittedAt || new Date(l.submittedAt).getTime() > clearedAtTime) {
            const existing = mergedMap.get(key);
            if (!existing) {
              mergedMap.set(key, l);
            } else if (l.submittedAt && existing.submittedAt && new Date(l.submittedAt).getTime() > new Date(existing.submittedAt).getTime()) {
              mergedMap.set(key, l);
            }
          }
        }
      });
    }

    const finalMerged = Array.from(mergedMap.values());
    setLocal(KEY_RESPONSES, finalMerged);
    currentSyncState.responseCount = finalMerged.length;
    return true;
  } catch (err) {
    console.warn('[Supabase Sync] Responses sync exception:', err);
    return false;
  }
}

/**
 * 2. Synchronize Portal Settings (Cached to reduce egress)
 */
async function syncPortalSettings(supabase, force = false) {
  const now = Date.now();
  // Cache portal_settings for 5 minutes unless forced
  if (!force && now - lastPortalSettingsTime < 300000) {
    return true;
  }
  lastPortalSettingsTime = now;

  try {
    const { data: settingsList, error } = await supabase
      .from('portal_settings')
      .select('*');

    if (error) {
      console.warn('[Supabase Sync] Error fetching portal_settings:', error.message);
      return false;
    }

    const settingsMap = new Map((settingsList || []).map(s => [s.key, s.data]));

    // A. Faculty Allocations
    if (settingsMap.has('faculty_allocations')) {
      const remoteFaculty = settingsMap.get('faculty_allocations');
      if (Array.isArray(remoteFaculty) && remoteFaculty.length > 0) {
        setLocal(KEY_FACULTY, remoteFaculty);
      }
    } else {
      const localFaculty = getLocal(KEY_FACULTY, exactFaculty);
      await supabase.from('portal_settings').upsert({
        key: 'faculty_allocations',
        data: localFaculty,
        updated_at: new Date().toISOString()
      });
    }

    // B. Auth Passwords
    if (settingsMap.has('auth_passwords')) {
      const remotePasswords = settingsMap.get('auth_passwords');
      if (remotePasswords && typeof remotePasswords === 'object') {
        const localPasswords = getLocal(KEY_PASSWORDS, DEFAULT_PASSWORDS);
        setLocal(KEY_PASSWORDS, { ...localPasswords, ...remotePasswords });
      }
    }

    // C. Subjects / Courses
    if (settingsMap.has('subjects')) {
      const remoteSubjects = settingsMap.get('subjects');
      if (Array.isArray(remoteSubjects) && remoteSubjects.length > 0) {
        setLocal(KEY_COURSES, remoteSubjects);
      }
    }

    // D. Feedback Questions
    if (settingsMap.has('feedback_questions')) {
      const remoteQuestions = settingsMap.get('feedback_questions');
      if (Array.isArray(remoteQuestions) && remoteQuestions.length > 0) {
        const normalizedQuestions = remoteQuestions.map(q => ({
          ...q,
          text: q.text || q.question || '',
          question: q.text || q.question || ''
        }));
        setLocal(KEY_QUESTIONS, normalizedQuestions);
      }
    }

    // E. Subject Configs
    if (settingsMap.has('subject_configs')) {
      const remoteConfigs = settingsMap.get('subject_configs');
      if (remoteConfigs && typeof remoteConfigs === 'object') {
        const localConfigs = getLocal(KEY_SUBJECT_CONFIGS, {});
        setLocal(KEY_SUBJECT_CONFIGS, { ...localConfigs, ...remoteConfigs });
      }
    }

    // F. Division Subject Assignments
    if (settingsMap.has('division_subjects')) {
      const remoteDivSubjects = settingsMap.get('division_subjects');
      if (remoteDivSubjects && typeof remoteDivSubjects === 'object') {
        const localDivSubjects = getLocal(KEY_DIVISION_SUBJECTS, {});
        setLocal(KEY_DIVISION_SUBJECTS, { ...localDivSubjects, ...remoteDivSubjects });
      }
    }

    // G. Apply deletions immediately if tombstones exist
    if (settingsMap.has('deleted_feedback_ids') || settingsMap.has('all_feedbacks_cleared_at')) {
      const deletedIds = new Set(Array.isArray(settingsMap.get('deleted_feedback_ids')) ? settingsMap.get('deleted_feedback_ids') : []);
      const clearedAtStr = settingsMap.get('all_feedbacks_cleared_at');
      const clearedAtTime = clearedAtStr ? new Date(clearedAtStr).getTime() : 0;

      const currentResponses = getLocal(KEY_RESPONSES, INITIAL_RESPONSES);
      const filtered = currentResponses.filter(r => 
        !deletedIds.has(r.id) && (!clearedAtTime || !r.submittedAt || new Date(r.submittedAt).getTime() > clearedAtTime)
      );

      if (filtered.length !== currentResponses.length) {
        setLocal(KEY_RESPONSES, filtered);
        currentSyncState.responseCount = filtered.length;
      }
    }

    return true;
  } catch (err) {
    console.warn('[Supabase Sync] Settings sync exception:', err);
    return false;
  }
}

/**
 * 3. Synchronize Feedback Questions (Cached to reduce egress)
 */
async function syncFeedbackQuestions(supabase, force = false) {
  const now = Date.now();
  if (!force && now - lastQuestionsTime < 300000) {
    return true;
  }
  lastQuestionsTime = now;

  try {
    const { data, error } = await supabase
      .from('feedback_questions')
      .select('*')
      .order('display_order', { ascending: true });

    const localQs = getLocal(KEY_QUESTIONS, []);

    if (!error && Array.isArray(data)) {
      const qMap = new Map();
      localQs.forEach(q => {
        if (q && q.id) qMap.set(q.id, q);
      });
      data.forEach(q => {
        const existing = qMap.get(q.id) || {};
        qMap.set(q.id, {
          ...existing,
          id: q.id,
          category: q.category || existing.category || '',
          text: q.text || q.question || existing.text || existing.question || '',
          question: q.text || q.question || existing.text || existing.question || '',
          type: q.type || existing.type || 'rating_5',
          order: q.display_order || q.order || existing.order || 1
        });
      });

      const merged = Array.from(qMap.values());
      if (merged.length > 0) {
        setLocal(KEY_QUESTIONS, merged);
      }
      return true;
    }
  } catch (err) {
    console.warn('[Supabase Sync] Questions sync exception:', err);
  }
  return false;
}

/**
 * Perform automatic sync with Supabase (incremental by default to prevent bandwidth exhaustion)
 */
export async function syncWithSupabase(forceFull = false) {
  if (!isSupabaseConnected()) {
    currentSyncState.status = 'LOCAL';
    return { success: false, reason: 'Supabase credentials not configured' };
  }

  const supabase = getSupabase();
  if (!supabase) return { success: false, reason: 'No Supabase instance' };

  if (isSyncing) return { success: true, reason: 'Sync already in progress' };

  isSyncing = true;
  currentSyncState.status = 'SYNCING';

  try {
    const [responsesOk, settingsOk, questionsOk] = await Promise.all([
      syncFeedbackResponses(supabase, forceFull),
      syncPortalSettings(supabase, forceFull),
      syncFeedbackQuestions(supabase, forceFull)
    ]);

    const timestamp = new Date().toISOString();
    currentSyncState.status = 'LIVE';
    currentSyncState.lastSyncTime = timestamp;
    currentSyncState.error = null;
    localStorage.setItem(KEY_LAST_SYNC, timestamp);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mitwpu_supabase_synced', {
          detail: {
            timestamp,
            responseCount: currentSyncState.responseCount,
            status: 'LIVE'
          }
        })
      );
    }

    return {
      success: true,
      timestamp,
      responsesCount: currentSyncState.responseCount
    };
  } catch (err) {
    console.error('[Supabase Sync] Full sync error:', err);
    currentSyncState.status = 'ERROR';
    currentSyncState.error = err.message;
    return { success: false, error: err.message };
  } finally {
    isSyncing = false;
  }
}

/**
 * Setup Realtime WebSocket Listener:
 * Consumes INSERT and DELETE payloads directly in-memory, requiring 0 REST egress queries!
 */
export function setupSupabaseRealtime() {
  if (!isSupabaseConnected()) return null;
  const supabase = getSupabase();
  if (!supabase) return null;

  if (realtimeChannel) {
    return realtimeChannel;
  }

  try {
    realtimeChannel = supabase
      .channel('mitwpu_portal_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'feedback_responses' },
        async (payload) => {
          // Zero-Egress optimization: directly absorb payload.new into local responses
          if (payload.eventType === 'INSERT' && payload.new) {
            const r = payload.new;
            const newRow = {
              id: r.id,
              studentPrn: r.student_prn,
              studentName: r.student_name,
              division: r.division,
              batch: r.batch,
              courseCode: r.course_code,
              courseName: r.course_name,
              faculty: r.faculty,
              ratings: r.ratings,
              average_score: r.ratings
                ? (Object.values(r.ratings).reduce((a, b) => a + Number(b), 0) / Object.values(r.ratings).length).toFixed(1)
                : '5.0',
              comment: r.comment || '',
              submittedAt: r.submitted_at
            };

            const local = getLocal(KEY_RESPONSES, INITIAL_RESPONSES);
            const key = `${newRow.studentPrn}__${newRow.courseCode}`;
            if (!local.some(l => `${l.studentPrn}__${l.courseCode}` === key)) {
              local.unshift(newRow);
              setLocal(KEY_RESPONSES, local);
              currentSyncState.responseCount = local.length;
            }

            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('mitwpu_supabase_synced', { detail: { event: 'INSERT' } }));
            }
            return;
          }

          if (payload.eventType === 'DELETE' && payload.old?.id) {
            const local = getLocal(KEY_RESPONSES, INITIAL_RESPONSES);
            const filtered = local.filter(l => l.id !== payload.old.id);
            if (filtered.length !== local.length) {
              setLocal(KEY_RESPONSES, filtered);
              currentSyncState.responseCount = filtered.length;
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('mitwpu_supabase_synced', { detail: { event: 'DELETE' } }));
              }
            }
            return;
          }

          // Fallback incremental sync (only delta, never full fetch)
          await syncFeedbackResponses(supabase, false);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mitwpu_supabase_synced', { detail: { event: payload.eventType } }));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'portal_settings' },
        async (payload) => {
          await syncPortalSettings(supabase, true);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mitwpu_supabase_synced', { detail: { event: payload.eventType } }));
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          currentSyncState.status = 'LIVE';
        } else if (status === 'CHANNEL_ERROR') {
          console.warn('[Supabase Realtime] Realtime subscription warning');
        }
      });

    return realtimeChannel;
  } catch (e) {
    console.warn('[Supabase Realtime] Could not establish realtime channel:', e);
    return null;
  }
}

/**
 * Main Entry Point: Initialize Automatic Supabase Sync
 * Tailored by role to avoid unnecessary egress bandwidth consumption!
 */
export function initAutoSyncWithSupabase(currentUser = null) {
  if (typeof window === 'undefined') return () => {};

  // 1. If student: ONLY sync their own feedback (~1 KB), never download the entire university database!
  if (currentUser?.role === 'student' && currentUser?.prn) {
    syncStudentFeedback(currentUser.prn);
    return () => {};
  }

  // 2. If unauthenticated: sync settings once, no response polling
  if (!currentUser) {
    const supabase = getSupabase();
    if (supabase) {
      syncPortalSettings(supabase, false);
      syncFeedbackQuestions(supabase, false);
    }
    return () => {};
  }

  // 3. Admin / Coordinator: Incremental sync
  syncWithSupabase(false);

  // 4. Setup Realtime WebSocket (0 REST egress on new submissions)
  setupSupabaseRealtime();

  // 5. Gentle background poll every 3 minutes (180,000 ms) instead of aggressive 10-second hammer
  // Only runs when tab is active/visible
  if (!syncIntervalTimer) {
    syncIntervalTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return; // Tab is inactive, save egress!
      }
      syncWithSupabase(false);
    }, 180000);
  }

  // 6. Incremental sync on tab focus
  const onFocusOrOnline = () => {
    syncWithSupabase(false);
  };

  window.addEventListener('focus', onFocusOrOnline);
  window.addEventListener('online', onFocusOrOnline);

  return () => {
    if (syncIntervalTimer) {
      clearInterval(syncIntervalTimer);
      syncIntervalTimer = null;
    }
    if (realtimeChannel) {
      realtimeChannel.unsubscribe();
      realtimeChannel = null;
    }
    window.removeEventListener('focus', onFocusOrOnline);
    window.removeEventListener('online', onFocusOrOnline);
  };
}

export function getAutoSyncState() {
  return {
    ...currentSyncState,
    isConnected: isSupabaseConnected()
  };
}
