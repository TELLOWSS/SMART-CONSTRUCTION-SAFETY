import { processArchive } from './utils/webArchive';
import { SignatureEditor, type SignatureRole } from './components/SignatureEditor';
import { ReportSignature } from './components/ReportSignature';
import { ReportBook } from './components/ReportBook';
import { EvidenceSheets } from './components/EvidenceSheets';

import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { ProjectHeader } from './components/ProjectHeader';
import { LaborCostTable } from './components/LaborCostTable';
import { SafetyCostTable } from './components/SafetyCostTable';
import { PhotoLedger } from './components/PhotoLedger';
import { DailyLogManager } from './components/DailyLogManager';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RestoreOptionsModal, RestoreSelections, RestoreSummary } from './components/RestoreOptionsModal';
import { ProjectInfo, Worker, PhotoEvidence, DailyAttendance, DailyAttendanceRole, SafetyItem, WORKER_ROLES } from './types';
import { Printer, Layout, FileText, ShieldCheck, CalendarCheck, HelpCircle, BarChart3, ChevronRight, ChevronUp, Clock, Download, Upload, RotateCcw, ShoppingCart, Loader2, Save, FilePlus, ArrowLeftRight, Trash2, Lock, LockOpen } from 'lucide-react';
import type { MonthlySnapshot } from './utils/excelReport';

import { loadWorkspace, saveWorkspace, isDesktop, pickNativeBackup, nativePhotoUrl, saveNativeBackup, saveNativeExcel, saveNativePdf } from './utils/workspaceStorage';
import { monthlyWorkers, laborTotal } from './utils/monthlyAccounting';

const GeminiAssistant = lazy(() => import('./components/GeminiAssistant').then(module => ({ default: module.GeminiAssistant })));
const UserGuide = lazy(() => import('./components/UserGuide').then(module => ({ default: module.UserGuide })));

// Helper to get local date string (YYYY-MM-DD) correctly considering timezone offset
const getLocalDateString = () => {
  const now = new Date();
  // Adjust for timezone offset to ensure we get the correct local date
  const localDate = new Date(now.getTime() - (now.getTimezoneOffset() * 60000));
  return localDate.toISOString().split('T')[0];
};

const INITIAL_PROJECT_INFO: ProjectInfo = {
  siteName: '',
  managerName: '',
  safetyManagerName: '',
  year: new Date().getFullYear(),
  month: new Date().getMonth() + 1,
  companyName: '',
  reportDate: getLocalDateString() // Fixed: Use local date
};


// 주민등록번호 뒷자리 마스킹 - LocalStorage 평문 저장 방지
const maskRRN = (rrn: string): string => {
  if (!rrn) return '';
  const trimmed = rrn.replace(/\s/g, '');
  if (trimmed.includes('-')) return `${trimmed.split('-')[0]}-*******`;
  if (trimmed.length >= 6) return `${trimmed.slice(0, 6)}-*******`;
  return '*******-*******';
};

const maskWorkersRRN = (workers: Worker[]): Worker[] =>
  workers.map(w => ({ ...w, rrn: maskRRN(w.rrn) }));

const getMonthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

interface RestoreModalState {
  fileName: string;
  parsed: any;
  summary: RestoreSummary;
  selections: RestoreSelections;
}

const getPrevMonthKey = (monthKey: string): string => {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return monthKey;

  if (month === 1) {
    return `${year - 1}-12`;
  }

  return `${year}-${String(month - 1).padStart(2, '0')}`;
};

const getYearMonthFromKey = (monthKey: string): { year: number; month: number } => {
  const [yearStr, monthStr] = monthKey.split('-');
  return {
    year: Number(yearStr) || new Date().getFullYear(),
    month: Number(monthStr) || (new Date().getMonth() + 1),
  };
};

const extractBackupMonths = (backupData: any): string[] => {
  const monthSet = new Set<string>();
  const data = backupData?.data || backupData;
  if (!data) return [];

  if (data.projectInfo?.year && data.projectInfo?.month) {
    const year = Number(data.projectInfo.year);
    const month = Number(data.projectInfo.month);
    if (year > 2000 && month >= 1 && month <= 12) {
      monthSet.add(`${year}-${String(month).padStart(2, '0')}`);
    }
  }
  if (data.monthlySnapshots && typeof data.monthlySnapshots === 'object') {
    Object.keys(data.monthlySnapshots).forEach(k => {
      if (/^\d{4}-\d{2}$/.test(k)) monthSet.add(k);
    });
  }
  if (data.attendance && typeof data.attendance === 'object') {
    Object.keys(data.attendance).forEach(d => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) monthSet.add(d.slice(0, 7));
    });
  }
  if (data.safetyAttendance && typeof data.safetyAttendance === 'object') {
    Object.keys(data.safetyAttendance).forEach(d => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) monthSet.add(d.slice(0, 7));
    });
  }
  if (Array.isArray(data.laborPhotos)) {
    data.laborPhotos.forEach((p: any) => {
      if (p?.date && /^\d{4}-\d{2}/.test(p.date)) monthSet.add(p.date.slice(0, 7));
    });
  }
  if (Array.isArray(data.safetyPhotos)) {
    data.safetyPhotos.forEach((p: any) => {
      if (p?.date && /^\d{4}-\d{2}/.test(p.date)) monthSet.add(p.date.slice(0, 7));
    });
  }

  return Array.from(monthSet).sort();
};

function App() {
  const [activeTab, setActiveTab] = useState<'setup' | 'daily' | 'preview' | 'guide'>('guide');
  const [signatureEditor, setSignatureEditor] = useState<SignatureRole | null>(null);
  const [projectInfo, setProjectInfo] = useState<ProjectInfo>(INITIAL_PROJECT_INFO);
  const [rawWorkers, setWorkers] = useState<Worker[]>([]);
  const [attendance, setAttendance] = useState<DailyAttendance>({});
  const [attendanceRole, setAttendanceRole] = useState<DailyAttendanceRole>({});
  const [rawSafetyWorkers, setSafetyWorkers] = useState<Worker[]>([]);
  const [safetyAttendance, setSafetyAttendance] = useState<DailyAttendance>({});
  const [safetyAttendanceRole, setSafetyAttendanceRole] = useState<DailyAttendanceRole>({});
  const monthScope = getMonthKey(projectInfo.year, projectInfo.month);
  const workers = React.useMemo(() => monthlyWorkers(rawWorkers, attendance, monthScope), [rawWorkers, attendance, monthScope]);
  const safetyWorkers = React.useMemo(() => monthlyWorkers(rawSafetyWorkers, safetyAttendance, monthScope), [rawSafetyWorkers, safetyAttendance, monthScope]);
  const [storageStatus, setStorageStatus] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'error' | 'blocked'>('loading');
  const [hydrated, setHydrated] = useState(false);
  const [saveRetry, setSaveRetry] = useState(0);
  const [safetyItems, setSafetyItems] = useState<SafetyItem[]>([]);
  const [laborPhotos, setLaborPhotos] = useState<PhotoEvidence[]>([]);
  const [safetyPhotos, setSafetyPhotos] = useState<PhotoEvidence[]>([]);
  const [currentTime, setCurrentTime] = useState<string>('');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupProgress, setBackupProgress] = useState(0);
  const [printNotice, setPrintNotice] = useState('');
  const [isPrinting, setIsPrinting] = useState(false); // New state for print loading
  const [wantLaborCost, setShowLaborCost] = useState(true); // Toggle for 유도원/감시자 인건비 section in Report
  const [wantSafetyCost, setShowSafetyCost] = useState(true); // Toggle for 안전시설 인건비 section in Report
  const [wantSafetyItems, setShowSafetyItems] = useState(true);
  const showSafetyItems = wantSafetyItems && safetyItems.length > 0;
  const showSafetyLabor = wantSafetyCost && safetyWorkers.length > 0;
  const showLaborCost = wantLaborCost && workers.length > 0;
  const showSafetyCost = showSafetyLabor || showSafetyItems;
  const [layoutError, setLayoutError] = useState('');
  const [annualBudget, setAnnualBudget] = useState<number>(0); // 연간 계상액(예산)
  const [uploadQualityPreset, setUploadQualityPreset] = useState<'low' | 'balanced' | 'high'>('balanced');
  const [monthlySnapshots, setMonthlySnapshots] = useState<Record<string, MonthlySnapshot>>({});
  const [aggregationMode, setAggregationMode] = useState<'single' | 'range'>('single');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [rangeStartMonth, setRangeStartMonth] = useState<string>('');
  const [rangeEndMonth, setRangeEndMonth] = useState<string>('');
  const [graphMode, setGraphMode] = useState<'recent6' | 'year12' | 'range'>('recent6');
  const [graphYear, setGraphYear] = useState<string>('');
  const [graphRangeStartMonth, setGraphRangeStartMonth] = useState<string>('');
  const [graphRangeEndMonth, setGraphRangeEndMonth] = useState<string>('');
  const [restoreModalState, setRestoreModalState] = useState<RestoreModalState | null>(null);

  // Accordion Section Collapse States in Setup Tab to reduce scroll fatigue (스크롤 압박 개선)
  const [laborCollapsed, setLaborCollapsed] = useState(true);
  const [safetyWorkersCollapsed, setSafetyWorkersCollapsed] = useState(true);
  const [safetyItemsCollapsed, setSafetyItemsCollapsed] = useState(true);
  const [laborPhotosCollapsed, setLaborPhotosCollapsed] = useState(true);
  const [safetyPhotosCollapsed, setSafetyPhotosCollapsed] = useState(true);
  const [showScrollTop, setShowScrollTop] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoDateOrder = projectInfo.photoDateOrder === 'desc' ? 'desc' : 'asc';
  const photoOrderControl = <label className="inline-flex items-center gap-2 text-xs font-semibold">사진 날짜 순서
    <select value={photoDateOrder} className="border rounded-lg bg-white px-2 py-1.5"
      onChange={e => { const order = e.target.value === 'desc' ? 'desc' : 'asc'; setProjectInfo(prev=>({...prev,photoDateOrder:order})); }}>
      <option value="asc">오래된 날짜부터</option><option value="desc">최신 날짜부터</option>
    </select></label>;
  const photoStateRef = useRef<{ laborPhotos: PhotoEvidence[]; safetyPhotos: PhotoEvidence[] }>({ laborPhotos: [], safetyPhotos: [] });

  // Clock for Header (KST)
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      // KST is UTC+9
      const kstTime = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short', // (월)
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(now);
      setCurrentTime(kstTime);
    };
    
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Back to Top button visibility listener
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 300) {
        setShowScrollTop(true);
      } else {
        setShowScrollTop(false);
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Prevent accidental data loss on refresh/close
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Only trigger if there is some data
      if (storageStatus === 'saving' || storageStatus === 'error') {
        e.preventDefault();
        e.returnValue = ''; // Standard for Chrome/Firefox
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [storageStatus]);

  // Restore once, before any automatic write. Legacy browser data remains untouched.
  useEffect(() => {
    let cancelled = false;
    loadWorkspace().then(parsed => {
      if (cancelled) return;
      if (parsed) {
        setProjectInfo(parsed.projectInfo || INITIAL_PROJECT_INFO);
        setWorkers(parsed.workers || []);
        setAttendance(parsed.attendance || {});
        setAttendanceRole(parsed.attendanceRole || {});
        setSafetyWorkers(parsed.safetyWorkers || []);
        setSafetyAttendance(parsed.safetyAttendance || {});
        setSafetyAttendanceRole(parsed.safetyAttendanceRole || {});
        setSafetyItems(parsed.safetyItems || []);
        setLaborPhotos(parsed.laborPhotos || []);
        setSafetyPhotos(parsed.safetyPhotos || []);
        setAnnualBudget(Number(parsed.annualBudget || 0));
        setUploadQualityPreset(parsed.uploadQualityPreset || 'balanced');
        setMonthlySnapshots(parsed.monthlySnapshots || {});
        setActiveTab('setup');
      }
      setHydrated(true);
      setStorageStatus('ready');
    }).catch(error => {
      console.error('저장 자료 복구 실패', error);
      if (!cancelled) setStorageStatus('blocked');
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    let obsolete = false;
    setStorageStatus('saving');
    const timer = setTimeout(() => {
      saveWorkspace({ projectInfo, workers: maskWorkersRRN(workers), attendance, attendanceRole,
        safetyWorkers: maskWorkersRRN(safetyWorkers), safetyAttendance, safetyAttendanceRole,
        safetyItems, annualBudget, uploadQualityPreset, monthlySnapshots, laborPhotos, safetyPhotos,
        updatedAt: Date.now() }).then(() => {
          if (!obsolete) setStorageStatus('saved');
        }).catch(error => {
          console.error('자료 저장 실패', error);
          if (!obsolete) setStorageStatus('error');
        });
    }, 500);
    return () => { obsolete = true; clearTimeout(timer); };
  }, [hydrated, projectInfo, workers, attendance, attendanceRole, safetyWorkers, safetyAttendance,
    safetyAttendanceRole, safetyItems, annualBudget, uploadQualityPreset, monthlySnapshots, laborPhotos, safetyPhotos, saveRetry]);

  useEffect(() => {
    photoStateRef.current = { laborPhotos, safetyPhotos };
  }, [laborPhotos, safetyPhotos]);

  // 앱 언마운트 시 blob URL 정리
  useEffect(() => {
    return () => {
      [...photoStateRef.current.laborPhotos, ...photoStateRef.current.safetyPhotos].forEach(photo => {
        if (photo.fileUrl && photo.fileUrl.startsWith('blob:')) {
          URL.revokeObjectURL(photo.fileUrl);
        }
      });
    };
  }, []);

  // Validation function for required fields before report generation
  const validateBeforePrint = (options: {
    includeLaborCost: boolean;
    includeSafetyLabor: boolean;
    includeSafetyItems: boolean;
  }): { isValid: boolean; errors: string[] } => {
    const errors: string[] = [];
    
    // Required fields validation
    if (!projectInfo.siteName?.trim()) {
      errors.push("공사명을 입력하세요.");
    }
    if (!projectInfo.managerName?.trim()) {
      errors.push("현장대리인 이름을 입력하세요.");
    }
    if (!projectInfo.safetyManagerName?.trim()) {
      errors.push("안전팀장 이름을 입력하세요.");
    }
    if (!projectInfo.companyName?.trim()) {
      errors.push("업체명(수급인)을 입력하세요.");
    }
    
    // Business logic validation (선택한 출력 항목 기준)
    if (options.includeLaborCost && workers.length === 0) {
      errors.push("유도원/감시자 인건비 출력을 위해 최소 1명 이상의 근로자를 등록하세요.");
    }

    if (options.includeSafetyLabor && !safetyWorkers.length) errors.push("안전시설 근로자를 등록하세요.");
    if (options.includeSafetyItems && !safetyItems.length) errors.push("재료비 내역을 등록하세요.");

    // Year month validation
    if (!projectInfo.year || projectInfo.year < 1900 || projectInfo.year > 2100) {
      errors.push("올바른 연도를 입력하세요.");
    }
    if (!projectInfo.month || projectInfo.month < 1 || projectInfo.month > 12) {
      errors.push("올바른 월을 입력하세요.");
    }
    
    return {
      isValid: errors.length === 0,
      errors
    };
  };

  const handlePrintWithOptions = (options: {
    paper?: boolean;
    includeLaborCost: boolean;
    includeSafetyLabor: boolean;
    includeSafetyItems: boolean;
  }) => {
    if (isPrinting) return;
    setPrintNotice('');
    if (storageStatus !== 'saved') { alert('저장 완료 후 출력하세요.'); return; }
    const includesSafety = options.includeSafetyLabor || options.includeSafetyItems;
    if ([...(options.includeLaborCost ? laborPhotos : []), ...(includesSafety ? safetyPhotos : [])].some(p => !p.date?.startsWith(currentMonthKey+'-'))) { alert('귀속월 외 사진이 있습니다. 사진 날짜를 확인한 후 출력하세요.'); return; }
    if (!options.includeLaborCost && !includesSafety) {
      alert('출력할 보고서 항목이 없습니다.\n\n최소 1개 이상(유도원/감시자 또는 안전시설) 항목을 포함으로 설정해주세요.');
      setActiveTab('preview');
      return;
    }

    const validation = validateBeforePrint(options);
    
    if (!validation.isValid) {
      alert(`❌ 보고서를 생성할 수 없습니다.\n다음 항목들을 확인하세요:\n\n${validation.errors.map(e => `• ${e}`).join('\n')}`);
      setActiveTab('setup');
      return;
    }

    setShowLaborCost(options.includeLaborCost);
    setShowSafetyCost(options.includeSafetyLabor);
    setShowSafetyItems(options.includeSafetyItems);

    setIsPrinting(true);
    setActiveTab('preview');

    requestAnimationFrame(() => requestAnimationFrame(async () => {
      try {
        await document.fonts.ready;
        const book = document.querySelector<HTMLElement>('.paper-stack');
        if (!book?.children.length || book.dataset.error) throw new Error(book?.dataset.error || '출력할 페이지가 없습니다.');
        const pictures = Array.from(book.querySelectorAll<HTMLImageElement>('img'));
        await Promise.all(pictures.map(async picture => {
          try { await picture.decode(); } catch {
            const page = picture.closest('article')?.querySelector('footer b')?.textContent;
            throw new Error((page || '') + '쪽의 ' + (picture.alt || '이미지') + '을(를) 읽을 수 없습니다.');
          }
        }));
        if (isDesktop() && !options.paper) {
          const name = (projectInfo.siteName || '현장').replace(/[<>:"/\\|?*]/g, '-');
          const section = options.includeLaborCost && includesSafety ? '전체' : options.includeLaborCost ? '유도원' : '안전시설';
          const saved = await saveNativePdf(`세이프닥_${name}_${currentMonthKey}_${section}.pdf`);
          setPrintNotice(saved ? 'PDF 저장을 완료했습니다.' : 'PDF 저장을 취소했습니다.');
        } else {
          window.print();
        }
      } catch (error) {
        setPrintNotice(error instanceof Error ? error.message : String(error));
      } finally {
        setIsPrinting(false);
      }
    }));
  };

  const handlePrint = () => {
    handlePrintWithOptions({
      includeLaborCost: showLaborCost,
      includeSafetyLabor: showSafetyLabor,
      includeSafetyItems: showSafetyItems,
    });
  };

  const handlePrintLaborOnly = () => {
    handlePrintWithOptions({
      includeLaborCost: true,
      includeSafetyLabor: false,
      includeSafetyItems: false,
    });
  };

  const handlePrintSafetyOnly = () => {
    handlePrintWithOptions({
      includeLaborCost: false,
      includeSafetyLabor: !!safetyWorkers.length,
      includeSafetyItems: !!safetyItems.length,
    });
  };

  // --- Backup & Restore Logic ---

  const hasMonthlyRecords = Object.values(monthlySnapshots).some(snapshot =>
    snapshot.isClosed || snapshot.closedAt || snapshot.note?.trim() ||
    [snapshot.laborCost, snapshot.safetyWorkerCost, snapshot.materialCost, snapshot.totalCost, snapshot.photoCount]
      .some(value => value != null && Number(value) !== 0)
  );
  const hasDailyRecords = [attendance, attendanceRole, safetyAttendance, safetyAttendanceRole]
    .some(dates => Object.values(dates).some(entries => entries && Object.keys(entries).length > 0));
  const hasWorkspaceData = Boolean(
      projectInfo.siteName || 
      projectInfo.managerName || 
      projectInfo.safetyManagerName || 
      projectInfo.companyName || 
      workers.length > 0 || 
      safetyWorkers.length > 0 ||
      safetyItems.length > 0 || 
      laborPhotos.length > 0 ||
      safetyPhotos.length > 0 || annualBudget > 0 || hasMonthlyRecords || hasDailyRecords ||
      projectInfo.managerSignature || projectInfo.safetyManagerSignature
  );

  const handleBackup = async (): Promise<boolean> => {
    if (isDesktop() && storageStatus !== 'saved') { alert('현재 자료의 저장 완료를 확인한 후 다시 시도하세요.'); return false; }
    if (!hasWorkspaceData) {
        alert("저장할 데이터가 없습니다. 기본 설정 정보를 입력하거나 사진을 추가해주세요.");
        return false;
    }

    if (!confirm(`현재 작성 중인 데이터를 파일(SDOC)로 저장하시겠습니까?\n\n- 공사명: ${projectInfo.siteName || '(미입력)'}\n- 유도원/감시자 근로자: ${workers.length}명\n- 안전시설 근로자: ${safetyWorkers.length}명\n- 유도원/감시자 증빙 사진: ${laborPhotos.length}장\n- 안전시설 증빙 사진: ${safetyPhotos.length}장\n\n(사진 용량에 따라 시간이 소요될 수 있습니다)`)) return false;

    setIsBackingUp(true);
    setBackupProgress(0);

    try {
      const safeSiteName = (projectInfo.siteName || '무제').replace(/[/\\?%*:|"<>]/g, '-');
      const fileName = `세이프닥_백업_${safeSiteName}_${getMonthKey(projectInfo.year, projectInfo.month)}_${Date.now()}.sdoc`;
      if (isDesktop()) {
        const saved = await saveNativeBackup(fileName);
        if (!saved) return false;
        alert('백업 파일 저장이 완료되었습니다.');
        return true;
      }
      const blob = await processArchive<Blob>({workspace:{
        projectInfo, workers:maskWorkersRRN(workers), attendance, attendanceRole,
        safetyWorkers:maskWorkersRRN(safetyWorkers), safetyAttendance, safetyAttendanceRole,
        safetyItems, annualBudget, uploadQualityPreset, monthlySnapshots, laborPhotos, safetyPhotos
      }},setBackupProgress);
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      
      // Delay cleanup to ensure download triggers on all browsers
      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }, 100);

      alert('백업 다운로드를 요청했습니다. 다운로드 폴더에서 .sdoc 파일을 확인하세요.');
      return true;
    } catch (error) {
      console.error("Backup failed", error);
      const detail = error instanceof Error ? error.message : String(error);
      alert('백업을 저장하지 못했습니다.\n' + detail);
      return false;
    } finally {
      setIsBackingUp(false);
      setBackupProgress(0);
    }
  };

  const showBackupOptions = (parsed: any, fileName: string) => {
    // Enhanced validation
    if (!parsed.data) {
      alert("올바르지 않은 백업 파일 형식입니다.\n'data' 필드가 없습니다.");
      return;
    }

    // Version check (optional but recommended for future compatibility)
    const version = parsed.version || "1.0";
    if (version.startsWith("2") || version.startsWith("3")) {
      alert(`⚠️ 이 백업 파일은 더 최신 버전(${version})으로 생성되었습니다.\n앱을 최신 버전으로 업데이트하세요.`);
      return;
    }

    const sortedMonths = extractBackupMonths(parsed);
    let periodLabel = '정보 없음';
    if (sortedMonths.length === 1) {
      const [y, m] = sortedMonths[0].split('-');
      periodLabel = `${y}년 ${parseInt(m)}월 (1개월)`;
    } else if (sortedMonths.length > 1) {
      const [sy, sm] = sortedMonths[0].split('-');
      const [ey, em] = sortedMonths[sortedMonths.length - 1].split('-');
      periodLabel = `${sy}년 ${parseInt(sm)}월 ~ ${ey}년 ${parseInt(em)}월 (총 ${sortedMonths.length}개월)`;
    }

    const summary: RestoreSummary = {
      siteName: parsed.data.projectInfo?.siteName || '미입력',
      workerCount: Array.isArray(parsed.data.workers) ? parsed.data.workers.length : 0,
      laborAttendanceDays: parsed.data.attendance ? Object.keys(parsed.data.attendance).length : 0,
      laborPhotoCount: Array.isArray(parsed.data.laborPhotos) ? parsed.data.laborPhotos.length : (Array.isArray(parsed.data.photos) ? parsed.data.photos.length : 0),
      safetyWorkerCount: Array.isArray(parsed.data.safetyWorkers) ? parsed.data.safetyWorkers.length : 0,
      safetyAttendanceDays: parsed.data.safetyAttendance ? Object.keys(parsed.data.safetyAttendance).length : 0,
      safetyPhotoCount: Array.isArray(parsed.data.safetyPhotos) ? parsed.data.safetyPhotos.length : 0,
      safetyItemCount: Array.isArray(parsed.data.safetyItems) ? parsed.data.safetyItems.length : 0,
      periodLabel,
    };

    setRestoreModalState({
      fileName,
      parsed,
      summary,
      selections: {
        mode: 'overwrite',
        restoreLabor: summary.workerCount > 0 || summary.laborPhotoCount > 0 || summary.laborAttendanceDays > 0 || (!summary.safetyWorkerCount && !summary.safetyItemCount && !summary.safetyPhotoCount && !summary.safetyAttendanceDays),
        restoreLaborAttendance: summary.laborAttendanceDays > 0,
        restoreLaborPhotos: summary.laborPhotoCount > 0,
        restoreSafety: summary.safetyWorkerCount > 0 || summary.safetyItemCount > 0 || summary.safetyPhotoCount > 0 || summary.safetyAttendanceDays > 0,
        restoreSafetyAttendance: summary.safetyAttendanceDays > 0,
        restoreSafetyPhotos: summary.safetyPhotoCount > 0,
      }
    });
  };
  const handleRestoreClick = async () => {
    if (isDesktop()) {
      try {
        const parsed = await pickNativeBackup();
        if (parsed) showBackupOptions(parsed, parsed.fileName);
      } catch (error) { alert('백업 파일을 열지 못했습니다.\n' + String(error)); }
      return;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ''; // Reset to allow same file selection
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = /\.sdoc$/i.test(file.name)
        ? await processArchive({file})
        : JSON.parse(await file.text());
      showBackupOptions(parsed,file.name);
    } catch(error) { alert('복구 파일을 읽지 못했습니다. '+String(error)); }
  };

  const backupInfo = restoreModalState?.parsed.data.projectInfo;
  const backupMonth = backupInfo?.year && backupInfo?.month
    ? getMonthKey(Number(backupInfo.year), Number(backupInfo.month))
    : restoreModalState ? extractBackupMonths(restoreModalState.parsed).at(-1) : undefined;
  const replaceWorkspace = Boolean(restoreModalState && (
    (backupMonth && backupMonth !== monthScope) ||
    (backupInfo && String(backupInfo.siteName || '').trim() !== String(projectInfo.siteName || '').trim())
  ));
  const applyRestoreSelections = async () => {
    if (!restoreModalState) return;

    const { parsed, summary } = restoreModalState;
    const selections = replaceWorkspace ? {
      mode: 'overwrite' as const,
      restoreLabor: true, restoreLaborAttendance: true, restoreLaborPhotos: true,
      restoreSafety: true, restoreSafetyAttendance: true, restoreSafetyPhotos: true,
    } : restoreModalState.selections;
    const isMergeMode = selections.mode === 'merge';
    const incomingProject = parsed.data.projectInfo;
    if (isCurrentMonthClosed) { alert('마감 해제 후 복구하세요.'); return; }
    if (isMergeMode && (!incomingProject || Number(incomingProject.year) !== Number(projectInfo.year) || Number(incomingProject.month) !== Number(projectInfo.month) || (projectInfo.siteName && incomingProject.siteName !== projectInfo.siteName))) { alert('다른 현장 또는 귀속월의 자료는 합칠 수 없습니다. 별도 백업 후 교체 복구하세요.'); return; }
    const mergeWorkers = (current: Worker[], incoming: Worker[]) => {
      const merged = new Map(current.map(worker => [worker.id, worker]));
      incoming.forEach(worker => {
        const previous = merged.get(worker.id) || {};
        merged.set(worker.id, { ...previous, ...worker });
      });
      return Array.from(merged.values()) as Worker[];
    };
    const mergeAttendance = (current: DailyAttendance, incoming: DailyAttendance) => {
      const merged: DailyAttendance = { ...current };
      Object.entries(incoming || {}).forEach(([date, entries]) => {
        merged[date] = {
          ...(merged[date] || {}),
          ...(entries || {}),
        };
      });
      return merged;
    };
    const mergeItems = (current: SafetyItem[], incoming: SafetyItem[]) => {
      const merged = new Map(current.map(item => [item.id, item]));
      incoming.forEach(item => merged.set(item.id, item));
      return Array.from(merged.values());
    };
    const mergePhotos = (current: PhotoEvidence[], incoming: PhotoEvidence[]) => {
      const merged = new Map(current.map(photo => [photo.id, photo]));
      incoming.forEach(photo => merged.set(photo.id, photo));
      return Array.from(merged.values());
    };

    if (!selections.restoreLabor && !selections.restoreSafety) {
      alert('복구할 항목을 하나 이상 선택하세요.');
      return;
    }

    if (incomingProject && (!Number.isInteger(Number(incomingProject.year)) || Number(incomingProject.month) < 1 || Number(incomingProject.month) > 12 || !Number.isInteger(Number(incomingProject.month)))) { alert('백업의 귀속연월이 잘못되었습니다.'); return; }
    // Validate all selected images before changing any state.
    const readPhotoArray = (value: unknown): PhotoEvidence[] => {
      if (value == null) return [];
      if (!Array.isArray(value)) throw new Error('사진 목록 오류');
      return value.map(photo => {
        if (isDesktop() && typeof photo?.id === "string" && nativePhotoUrl(photo.fileUrl)) return photo;
        if (!photo || typeof photo.id !== 'string' || typeof photo.fileUrl !== 'string' || !/^data:image\/(jpeg|png|webp|gif|bmp|avif);base64,/i.test(photo.fileUrl)) throw new Error('사진 파일 형식 오류');
        const encoded = photo.fileUrl.split(',')[1];
        if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) throw new Error('사진 데이터 손상');
        return photo;
      });
    };
    let restoredLabor: PhotoEvidence[] = [], restoredSafety: PhotoEvidence[] = [];
    try {
      if (selections.restoreLabor && selections.restoreLaborPhotos) restoredLabor = readPhotoArray(parsed.data.laborPhotos ?? parsed.data.photos);
      if (selections.restoreSafety && selections.restoreSafetyPhotos) restoredSafety = readPhotoArray(parsed.data.safetyPhotos);
    } catch (error) { console.error(error); alert('백업 사진 데이터에 오류가 있습니다. 기존 자료를 변경하지 않았습니다.'); return; }
    if (storageStatus !== 'saved') { alert('자동저장이 끝난 뒤 복구하세요.'); return; }
    if (hasWorkspaceData && !(await handleBackup())) return;
    if (hasWorkspaceData && !isDesktop() && !confirm('현재 자료 백업 파일이 정상 저장되었습니까?')) return;
    setMonthlySnapshots(prev => {
      const incomingSnapshots = restoreModalState.parsed.data.monthlySnapshots;
      if (!incomingSnapshots || typeof incomingSnapshots !== 'object') return isMergeMode ? prev : {};
      return isMergeMode ? { ...prev, ...incomingSnapshots } : incomingSnapshots;
    });

    if (!isMergeMode && selections.restoreLabor && selections.restoreLaborPhotos) {
      laborPhotos.forEach(p => {
        if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
      });
    }
    if (!isMergeMode && selections.restoreSafety && selections.restoreSafetyPhotos) {
      safetyPhotos.forEach(p => {
        if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
      });
    }

    const restoredMonths = extractBackupMonths(parsed);
    const latestMonthKey = restoredMonths[restoredMonths.length - 1];
    const minMonthKey = restoredMonths[0];

    let targetYear = projectInfo.year;
    let targetMonth = projectInfo.month;

    if (parsed.data.projectInfo?.year && parsed.data.projectInfo?.month) {
      targetYear = Number(parsed.data.projectInfo.year);
      targetMonth = Number(parsed.data.projectInfo.month);
    } else if (latestMonthKey) {
      const [yStr, mStr] = latestMonthKey.split('-');
      targetYear = Number(yStr);
      targetMonth = Number(mStr);
    }

    if (selections.restoreLabor) {
      setProjectInfo(prev => {
        const base = isMergeMode ? { ...prev, ...parsed.data.projectInfo } : {
          ...INITIAL_PROJECT_INFO,
          ...parsed.data.projectInfo,
        };
        return {
          ...base,
          year: targetYear,
          month: targetMonth,
        };
      });
      setAnnualBudget(prev => isMergeMode ? (Number(parsed.data.annualBudget || 0) || prev) : Number(parsed.data.annualBudget || 0));
      setUploadQualityPreset(prev => isMergeMode ? (parsed.data.uploadQualityPreset || prev) : (parsed.data.uploadQualityPreset || 'balanced'));
      setWorkers(prev => {
        const incomingWorkers = Array.isArray(parsed.data.workers) ? parsed.data.workers : [];
        return isMergeMode ? mergeWorkers(prev, incomingWorkers) : incomingWorkers;
      });
      if (selections.restoreLaborAttendance) {
        setAttendance(prev => {
          const incomingAttendance = selections.restoreLaborAttendance && parsed.data.attendance && typeof parsed.data.attendance === 'object' ? parsed.data.attendance : {};
          return isMergeMode ? mergeAttendance(prev, incomingAttendance) : incomingAttendance;
        });
        setAttendanceRole(prev => {
          const incomingAttendanceRole = selections.restoreLaborAttendance && parsed.data.attendanceRole && typeof parsed.data.attendanceRole === 'object' ? parsed.data.attendanceRole : {};
          return isMergeMode ? mergeAttendance(prev as any, incomingAttendanceRole as any) as any : incomingAttendanceRole;
        });
      }
      if (selections.restoreLaborPhotos) {
        setLaborPhotos(prev => isMergeMode ? mergePhotos(prev, restoredLabor) : restoredLabor);
      }
    } else if (parsed.data.projectInfo) {
      setProjectInfo(prev => ({
        ...prev,
        year: targetYear,
        month: targetMonth,
      }));
    }

    if (selections.restoreSafety) {
      setSafetyWorkers(prev => {
        const incomingWorkers = Array.isArray(parsed.data.safetyWorkers) ? parsed.data.safetyWorkers : [];
        return isMergeMode ? mergeWorkers(prev, incomingWorkers) : incomingWorkers;
      });
      if (selections.restoreSafetyAttendance) {
        setSafetyAttendance(prev => {
          const incomingAttendance = selections.restoreSafetyAttendance && parsed.data.safetyAttendance && typeof parsed.data.safetyAttendance === 'object' ? parsed.data.safetyAttendance : {};
          return isMergeMode ? mergeAttendance(prev, incomingAttendance) : incomingAttendance;
        });
        setSafetyAttendanceRole(prev => {
          const incomingSafetyAttendanceRole = selections.restoreSafetyAttendance && parsed.data.safetyAttendanceRole && typeof parsed.data.safetyAttendanceRole === 'object' ? parsed.data.safetyAttendanceRole : {};
          return isMergeMode ? mergeAttendance(prev as any, incomingSafetyAttendanceRole as any) as any : incomingSafetyAttendanceRole;
        });
      }
      setSafetyItems(prev => {
        const incomingItems = Array.isArray(parsed.data.safetyItems) ? parsed.data.safetyItems : [];
        return isMergeMode ? mergeItems(prev, incomingItems) : incomingItems;
      });

      if (selections.restoreSafetyPhotos) {
        setSafetyPhotos(prev => isMergeMode ? mergePhotos(prev, restoredSafety) : restoredSafety);
      }
    }

    const targetMonthKey = getMonthKey(targetYear, targetMonth);
    const minKey = minMonthKey || targetMonthKey;
    const maxKey = latestMonthKey || targetMonthKey;

    setSelectedMonth(targetMonthKey);
    setRangeStartMonth(minKey);
    setRangeEndMonth(maxKey);
    setGraphYear(String(targetYear));
    setGraphRangeStartMonth(minKey);
    setGraphRangeEndMonth(maxKey);

    const restoredSections: string[] = [];
    if (selections.restoreLabor) restoredSections.push(`유도원/감시자 인건비 (근로자 ${summary.workerCount}명${selections.restoreLaborAttendance ? `, 출역 날짜 ${summary.laborAttendanceDays}일` : ', 기존 출역 유지'}${selections.restoreLaborPhotos ? `, 사진 ${summary.laborPhotoCount}장` : ', 사진 제외'})`);
    if (selections.restoreSafety) restoredSections.push(`안전시설 인건비 (근로자 ${summary.safetyWorkerCount}명, 품목 ${summary.safetyItemCount}개${selections.restoreSafetyAttendance ? `, 출역 날짜 ${summary.safetyAttendanceDays}일` : ', 기존 출역 유지'}${selections.restoreSafetyPhotos ? `, 사진 ${summary.safetyPhotoCount}장` : ', 사진 제외'})`);
    if (summary.periodLabel) restoredSections.push(`백업 연월/월수 보정: ${summary.periodLabel}`);

    setStorageStatus('saving');
    setRestoreModalState(null);
    setActiveTab('setup');
    alert(`복구 자료를 적용했습니다. 상단 저장 완료 표시를 확인하세요.\n\n복구 방식: ${isMergeMode ? '병합' : '덮어쓰기'}\n공사 개요(사용 연월: ${targetYear}년 ${targetMonth}월) 및 월간 집계 범위가 백업 데이터에 맞게 자동 보정되었습니다.\n\n복구된 항목:\n${restoredSections.map(s => `• ${s}`).join('\n')}`);
  };

  // New Feature: Reset only monthly data (keep workers)
  const handleNewMonth = async () => {
    const next = new Date(projectInfo.year, projectInfo.month, 1);
    if (monthlySnapshots[getMonthKey(next.getFullYear(), next.getMonth()+1)]?.isClosed) { alert('다음 달은 이미 마감되어 있습니다. 기존 백업에서 확인하세요.'); return; }
    if (confirm("근로자·현장정보를 유지하고 출역·직책·재료비·사진을 비워 다음 달을 시작합니다. 먼저 현재 월 백업을 저장해야 합니다.")) {
        if (hasWorkspaceData && !(await handleBackup())) return;
        if (hasWorkspaceData && !isDesktop() && !confirm('다운로드된 백업 파일을 열어 확인하셨습니까? 확인 후에만 진행하세요.')) return;
        setAttendanceRole({});
        setSafetyAttendanceRole({});
        setSafetyItems([]);
        const nextKey = getMonthKey(next.getFullYear(), next.getMonth()+1);
        const carryRate = (list: Worker[]) => list.map(w => ({...w, daysWorked: 0, dailyRateHistory: {...w.dailyRateHistory, [currentMonthKey]: w.dailyRate, [nextKey]: w.dailyRateHistory?.[nextKey] ?? w.dailyRate}}));
        setWorkers(carryRate(workers));
        setSafetyWorkers(carryRate(safetyWorkers));
        // Clear daily log data
        setAttendance({});
        setSafetyAttendance({});
        setLaborPhotos(prev => {
            prev.forEach(p => {
                if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
            });
            return [];
        });
        setSafetyPhotos(prev => {
            prev.forEach(p => {
                if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
            });
            return [];
        });
        
        // Advance month automatically (optional convenience)
        setProjectInfo(prev => {
           let nextMonth = prev.month + 1;
           let nextYear = prev.year;
           if (nextMonth > 12) {
               nextMonth = 1;
               nextYear += 1;
           }
           return {
               ...prev,
               year: nextYear,
               month: nextMonth,
               reportDate: getLocalDateString() // Reset report date to today
           };
        });



        alert("월간 데이터가 초기화되었습니다.\n근로자 명단은 유지됩니다.");
        setSelectedMonth(getMonthKey(next.getFullYear(), next.getMonth()+1));
        setActiveTab('daily');
    }
  };

  const handleReset = async () => {
    if (confirm("모든 데이터를 완전히 삭제하고 초기화하시겠습니까? 먼저 백업을 저장하세요.")) {
      if (hasWorkspaceData && !(await handleBackup())) return;
      if (hasWorkspaceData && !isDesktop() && !confirm('백업 파일이 정상 저장되었는지 확인하셨습니까?')) return;
      // Critical: Revoke all object URLs to free memory
      laborPhotos.forEach(p => {
        if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
      });
      safetyPhotos.forEach(p => {
        if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl);
      });

      setProjectInfo({
        ...INITIAL_PROJECT_INFO,
        reportDate: getLocalDateString()
      });
      setWorkers([]);
      setAttendance({});
      setSafetyWorkers([]);
      setSafetyAttendance({});
      setSafetyItems([]);
      setLaborPhotos([]);
      setSafetyPhotos([]);
      setAnnualBudget(0);
      setMonthlySnapshots({});
      
      // Also clear local storage draft
      setAttendanceRole({});
      setSafetyAttendanceRole({});

      
      alert("초기화되었습니다.");
    }
  };

  // --- Worker Delete Logic (with attendance cleanup) ---

  const deleteWorkerFromLabor = (workerId: string) => {
    setWorkers(prev => prev.filter(w => w.id !== workerId));
    setAttendance(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(date => {
        if (updated[date]?.[workerId] !== undefined) {
          const day = { ...updated[date] };
          delete day[workerId];
          updated[date] = day;
        }
      });
      return updated;
    });
  };

  const deleteWorkerFromSafety = (workerId: string) => {
    setSafetyWorkers(prev => prev.filter(w => w.id !== workerId));
    setSafetyAttendance(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(date => {
        if (updated[date]?.[workerId] !== undefined) {
          const day = { ...updated[date] };
          delete day[workerId];
          updated[date] = day;
        }
      });
      return updated;
    });
  };

  // --- Worker Transfer Logic ---

  // Move a worker from 유도원/감시자 section to 안전시설 section
  const moveWorkerToSafety = (workerId: string) => {
    const worker = workers.find(w => w.id === workerId);
    if (!worker) return;
    // Move attendance data
    const newAttendance = { ...attendance };
    const newSafetyAttendance = { ...safetyAttendance };
    Object.keys(newAttendance).forEach(date => {
      if (newAttendance[date]?.[workerId] !== undefined) {
        newSafetyAttendance[date] = { ...(newSafetyAttendance[date] || {}), [workerId]: newAttendance[date][workerId] };
        const updatedDay = { ...newAttendance[date] };
        delete updatedDay[workerId];
        newAttendance[date] = updatedDay;
      }
    });
    const nextSourceRoles = { ...attendanceRole };
    const nextTargetRoles = { ...safetyAttendanceRole };
    for (const [date, entries] of Object.entries(nextSourceRoles)) {
      if (entries[workerId] === undefined) continue;
      nextTargetRoles[date] = { ...nextTargetRoles[date], [workerId]: entries[workerId] };
      const day = { ...entries }; delete day[workerId]; nextSourceRoles[date] = day;
    }
    setAttendanceRole(nextSourceRoles); setSafetyAttendanceRole(nextTargetRoles);
    setWorkers(prev => prev.filter(w => w.id !== workerId));
    setSafetyWorkers(prev => [...prev, worker]);
    setAttendance(newAttendance);
    setSafetyAttendance(newSafetyAttendance);
  };

  // Move a worker from 안전시설 section to 유도원/감시자 section
  const moveWorkerToLabor = (workerId: string) => {
    const worker = safetyWorkers.find(w => w.id === workerId);
    if (!worker) return;
    // Move attendance data
    const newAttendance = { ...attendance };
    const newSafetyAttendance = { ...safetyAttendance };
    Object.keys(newSafetyAttendance).forEach(date => {
      if (newSafetyAttendance[date]?.[workerId] !== undefined) {
        newAttendance[date] = { ...(newAttendance[date] || {}), [workerId]: newSafetyAttendance[date][workerId] };
        const updatedDay = { ...newSafetyAttendance[date] };
        delete updatedDay[workerId];
        newSafetyAttendance[date] = updatedDay;
      }
    });
    const nextSourceRoles = { ...safetyAttendanceRole };
    const nextTargetRoles = { ...attendanceRole };
    for (const [date, entries] of Object.entries(nextSourceRoles)) {
      if (entries[workerId] === undefined) continue;
      nextTargetRoles[date] = { ...nextTargetRoles[date], [workerId]: entries[workerId] };
      const day = { ...entries }; delete day[workerId]; nextSourceRoles[date] = day;
    }
    setSafetyAttendanceRole(nextSourceRoles); setAttendanceRole(nextTargetRoles);
    setSafetyWorkers(prev => prev.filter(w => w.id !== workerId));
    setWorkers(prev => [...prev, worker]);
    setAttendance(newAttendance);
    setSafetyAttendance(newSafetyAttendance);
  };

  // Move a photo from 유도원/감시자 to 안전시설 증빙사진
  const movePhotoToSafety = (photoId: string) => {
    const photo = laborPhotos.find(p => p.id === photoId);
    if (!photo) return;
    setLaborPhotos(prev => prev.filter(p => p.id !== photoId));
    setSafetyPhotos(prev => [...prev, photo]);
  };

  // Move a photo from 안전시설 to 유도원/감시자 증빙사진
  const movePhotoToLabor = (photoId: string) => {
    const photo = safetyPhotos.find(p => p.id === photoId);
    if (!photo) return;
    setSafetyPhotos(prev => prev.filter(p => p.id !== photoId));
    setLaborPhotos(prev => [...prev, photo]);
  };

  // Calculate stats for dashboard
  const totalLaborCost = laborTotal(workers);
  const totalSafetyWorkersCost = laborTotal(safetyWorkers);
  const totalMaterialCost = safetyItems.reduce((acc, curr) => acc + (curr.quantity * curr.unitPrice), 0);
  const totalSafetyCost = totalSafetyWorkersCost + totalMaterialCost;
  const totalCost = totalLaborCost + totalSafetyCost;
  const totalPhotos = [...laborPhotos, ...safetyPhotos].filter(p => p.date?.startsWith(monthScope+'-')).length;
  const annualSpent = totalCost + Object.entries(monthlySnapshots).filter(([key]) => key.startsWith(`${projectInfo.year}-`) && key !== monthScope).reduce((sum, [, snapshot]) => sum + snapshot.totalCost, 0);
  const executionRate = annualBudget > 0 ? (annualSpent / annualBudget) * 100 : 0;
  const remainingBudget = annualBudget - annualSpent;
  const currentMonthKey = getMonthKey(projectInfo.year, projectInfo.month);
  const currentMonthSnapshot = monthlySnapshots[currentMonthKey];
  const isCurrentMonthClosed = currentMonthSnapshot?.isClosed === true;
  const currentMonthClosedAt = currentMonthSnapshot?.closedAt
    ? new Date(currentMonthSnapshot.closedAt).toLocaleString('ko-KR')
    : '';
  const allSortedMonthlySnapshots = (Object.entries(monthlySnapshots) as [string, MonthlySnapshot][]).sort(([a], [b]) => a.localeCompare(b));
  const availableMonthKeys = allSortedMonthlySnapshots.map(([monthKey]) => monthKey);
  const normalizedSelectedMonth = selectedMonth || currentMonthKey;

  const normalizedRangeStart = rangeStartMonth || availableMonthKeys[0] || currentMonthKey;
  const normalizedRangeEnd = rangeEndMonth || availableMonthKeys[availableMonthKeys.length - 1] || currentMonthKey;
  const [rangeFrom, rangeTo] = normalizedRangeStart.localeCompare(normalizedRangeEnd) <= 0
    ? [normalizedRangeStart, normalizedRangeEnd]
    : [normalizedRangeEnd, normalizedRangeStart];

  const selectedSnapshotEntries = aggregationMode === 'single'
    ? allSortedMonthlySnapshots.filter(([monthKey]) => monthKey === normalizedSelectedMonth)
    : allSortedMonthlySnapshots.filter(([monthKey]) => monthKey >= rangeFrom && monthKey <= rangeTo);

  const selectedMonthsCount = selectedSnapshotEntries.length;
  const selectedLaborCost = selectedSnapshotEntries.reduce((sum, [, snapshot]) => sum + snapshot.laborCost, 0);
  const selectedSafetyWorkerCost = selectedSnapshotEntries.reduce((sum, [, snapshot]) => sum + snapshot.safetyWorkerCost, 0);
  const selectedMaterialCost = selectedSnapshotEntries.reduce((sum, [, snapshot]) => sum + snapshot.materialCost, 0);
  const selectedTotalCost = selectedSnapshotEntries.reduce((sum, [, snapshot]) => sum + snapshot.totalCost, 0);
  const selectedAverageCost = selectedMonthsCount > 0 ? selectedTotalCost / selectedMonthsCount : 0;
  const selectedPeriodLabel = aggregationMode === 'single'
    ? normalizedSelectedMonth
    : `${rangeFrom} ~ ${rangeTo}`;

  const previousPeriodEntries = aggregationMode === 'single'
    ? allSortedMonthlySnapshots.filter(([monthKey]) => monthKey === getPrevMonthKey(normalizedSelectedMonth))
    : allSortedMonthlySnapshots
        .filter(([monthKey]) => monthKey < rangeFrom)
        .slice(-selectedMonthsCount);

  const previousPeriodTotal = previousPeriodEntries.reduce((sum, [, snapshot]) => sum + snapshot.totalCost, 0);
  const deltaFromPrevious = selectedTotalCost - previousPeriodTotal;
  const deltaRateFromPrevious = previousPeriodTotal > 0
    ? (deltaFromPrevious / previousPeriodTotal) * 100
    : (selectedTotalCost > 0 ? 100 : 0);
  const selectedExecutionRate = annualBudget > 0 ? (selectedTotalCost / annualBudget) * 100 : 0;

  const availableYears = Array.from(new Set(availableMonthKeys.map(monthKey => monthKey.slice(0, 4))))
    .filter(Boolean)
    .sort();
  const normalizedGraphYear = graphYear || String(projectInfo.year);
  const normalizedGraphRangeStart = graphRangeStartMonth || availableMonthKeys[0] || currentMonthKey;
  const normalizedGraphRangeEnd = graphRangeEndMonth || availableMonthKeys[availableMonthKeys.length - 1] || currentMonthKey;
  const [graphRangeFrom, graphRangeTo] = normalizedGraphRangeStart.localeCompare(normalizedGraphRangeEnd) <= 0
    ? [normalizedGraphRangeStart, normalizedGraphRangeEnd]
    : [normalizedGraphRangeEnd, normalizedGraphRangeStart];

  const graphSnapshots = graphMode === 'recent6'
    ? allSortedMonthlySnapshots.slice(-6)
    : graphMode === 'year12'
      ? allSortedMonthlySnapshots.filter(([monthKey]) => monthKey.startsWith(`${normalizedGraphYear}-`)).slice(-12)
      : allSortedMonthlySnapshots.filter(([monthKey]) => monthKey >= graphRangeFrom && monthKey <= graphRangeTo);

  const graphTitleDescription = graphMode === 'recent6'
    ? '최근 6개월 기준 집행액 변동을 확인합니다.'
    : graphMode === 'year12'
      ? `${normalizedGraphYear}년 월별 집행액 추이를 확인합니다.`
      : `${graphRangeFrom} ~ ${graphRangeTo} 기간 집행액 추이를 확인합니다.`;

  const currentMonthGraphSnapshot: MonthlySnapshot = isCurrentMonthClosed && currentMonthSnapshot
    ? currentMonthSnapshot
    : {
        laborCost: totalLaborCost,
        safetyWorkerCost: totalSafetyWorkersCost,
        materialCost: totalMaterialCost,
        totalCost,
        photoCount: totalPhotos,
        updatedAt: Date.now(),
        isClosed: false,
      };
  const hasCurrentMonthInGraph = graphSnapshots.some(([monthKey]) => monthKey === currentMonthKey);
  const graphSnapshotsForDisplay: Array<[string, MonthlySnapshot]> = hasCurrentMonthInGraph
    ? graphSnapshots
    : [...graphSnapshots, [currentMonthKey, currentMonthGraphSnapshot] as [string, MonthlySnapshot]]
        .sort(([a], [b]) => a.localeCompare(b));

  const graphMonthlyRows = graphSnapshotsForDisplay.map(([monthKey, snapshot]) => {
    return {
      monthKey,
      snapshot,
      monthlyLaborCost: snapshot.laborCost,
      monthlySafetyWorkerCost: snapshot.safetyWorkerCost,
      monthlyMaterialCost: snapshot.materialCost,
      monthlyTotalCost: snapshot.totalCost,
    };
  });

  const maxGraphDisplayTotal = Math.max(...graphMonthlyRows.map(row => Math.max(row.monthlyTotalCost, 0)), 1);

  const printPeriodLabel = currentMonthKey;
  const { laborCost: printPeriodLaborCost, safetyWorkerCost: printPeriodSafetyWorkerCost,
    materialCost: printPeriodMaterialCost } = currentMonthGraphSnapshot;
  const selectedReportCost = (showLaborCost ? printPeriodLaborCost : 0)
    + (showSafetyLabor ? printPeriodSafetyWorkerCost : 0)
    + (showSafetyCost && showSafetyItems ? printPeriodMaterialCost : 0);
  const monthlySummary = (
    <section className="monthly-overview">
      <div><h2>월간 집행 집계</h2><span>선택 항목 합계</span><strong>{selectedReportCost.toLocaleString()} 원</strong></div>
      <dl>
        {showLaborCost && <div><dt>유도원·감시자 인건비</dt><dd>{printPeriodLaborCost.toLocaleString()} 원</dd></div>}
        {showSafetyLabor && <div><dt>안전시설 인건비</dt><dd>{printPeriodSafetyWorkerCost.toLocaleString()} 원</dd></div>}
        {showSafetyCost && showSafetyItems && <div><dt>안전시설 재료비</dt><dd>{printPeriodMaterialCost.toLocaleString()} 원</dd></div>}
      </dl>
    </section>
  );

  useEffect(() => {
    if (!selectedMonth || (availableMonthKeys.length > 0 && !availableMonthKeys.includes(selectedMonth))) {
      setSelectedMonth(currentMonthKey);
    }
  }, [selectedMonth, currentMonthKey, availableMonthKeys]);

  useEffect(() => {
    if (!rangeStartMonth || (availableMonthKeys.length > 0 && !availableMonthKeys.includes(rangeStartMonth))) {
      setRangeStartMonth(availableMonthKeys[0] || currentMonthKey);
    }
    if (!rangeEndMonth || (availableMonthKeys.length > 0 && !availableMonthKeys.includes(rangeEndMonth))) {
      setRangeEndMonth(availableMonthKeys[availableMonthKeys.length - 1] || currentMonthKey);
    }
  }, [rangeStartMonth, rangeEndMonth, availableMonthKeys, currentMonthKey]);

  useEffect(() => {
    if (!graphYear || (availableYears.length > 0 && !availableYears.includes(graphYear))) {
      setGraphYear(String(projectInfo.year));
    }
  }, [graphYear, projectInfo.year, availableYears]);

  useEffect(() => {
    if (!graphRangeStartMonth || (availableMonthKeys.length > 0 && !availableMonthKeys.includes(graphRangeStartMonth))) {
      setGraphRangeStartMonth(availableMonthKeys[0] || currentMonthKey);
    }
    if (!graphRangeEndMonth || (availableMonthKeys.length > 0 && !availableMonthKeys.includes(graphRangeEndMonth))) {
      setGraphRangeEndMonth(availableMonthKeys[availableMonthKeys.length - 1] || currentMonthKey);
    }
  }, [graphRangeStartMonth, graphRangeEndMonth, availableMonthKeys, currentMonthKey]);



  useEffect(() => {
    if (!hydrated) return;
    setMonthlySnapshots(prev => {
      const existing = prev[currentMonthKey];
      if (!existing && !totalLaborCost && !totalSafetyWorkersCost && !totalMaterialCost && !totalPhotos) return prev;
      if (existing?.isClosed) {
        return prev;
      }

      return {
        ...prev,
        [currentMonthKey]: {
          laborCost: totalLaborCost,
          safetyWorkerCost: totalSafetyWorkersCost,
          materialCost: totalMaterialCost,
          totalCost,
          photoCount: totalPhotos,
          updatedAt: Date.now(),
          isClosed: false,
          closedAt: undefined,
          note: existing?.note,
        }
      };
    });
  }, [hydrated, currentMonthKey, totalLaborCost, totalSafetyWorkersCost, totalMaterialCost, totalCost, totalPhotos]);

  const handleCloseCurrentMonth = () => {
    if (storageStatus !== 'saved') { alert('자동저장 완료 후 마감하세요.'); return; }
    if ([...laborPhotos, ...safetyPhotos].some(p => !p.date?.startsWith(currentMonthKey + '-'))) { alert('귀속월 외 사진이 있습니다. 사진 날짜를 확인하세요.'); return; }
    const noteInput = prompt('월 마감 메모를 입력하세요. (선택)');
    if (noteInput === null) return;

    setMonthlySnapshots(prev => ({
      ...prev,
      [currentMonthKey]: {
        laborCost: totalLaborCost,
        safetyWorkerCost: totalSafetyWorkersCost,
        materialCost: totalMaterialCost,
        totalCost,
        photoCount: totalPhotos,
        updatedAt: Date.now(),
        isClosed: true,
        closedAt: Date.now(),
        note: [currentMonthSnapshot?.note, noteInput.trim()].filter(Boolean).join(' / ') || undefined,
      }
    }));

    alert(`${currentMonthKey} 월이 마감되었습니다.\n마감 해제 전까지 입력 화면이 잠깁니다. 저장 완료 표시를 확인하세요.`);
  };

  const handleReopenCurrentMonth = () => {
    const reason = prompt(`${currentMonthKey} 월 마감 해제 사유를 입력하세요.`);
    if (!reason?.trim()) return;

    setMonthlySnapshots(prev => {
      const existing = prev[currentMonthKey];
      if (!existing) return prev;

      return {
        ...prev,
        [currentMonthKey]: {
          ...existing,
          isClosed: false,
          closedAt: undefined,
          note: `${existing.note || ''} [해제 ${new Date().toISOString()}] ${reason.trim()}`.trim(),
        }
      };
    });

    alert(`${currentMonthKey} 월 마감이 해제되었습니다.`);
  };

  const [exportingExcel, setExportingExcel] = useState(false);
  const handleExportExcel = async () => {
    if (exportingExcel) return;
    if (storageStatus !== 'saved') { alert('저장 완료 후 엑셀을 출력하세요.'); return; }
    setExportingExcel(true);
    try {
      const {buildExcelReport} = await import('./utils/excelReport');
      const bytes = await buildExcelReport({project:projectInfo, annualBudget, workers, safetyWorkers, attendance,
        safetyAttendance, roles:attendanceRole, safetyRoles:safetyAttendanceRole, items:safetyItems,
        laborPhotos, safetyPhotos, snapshots:monthlySnapshots, quality:uploadQualityPreset});
      const site = (projectInfo.siteName || '현장').replace(/[<>:"/\\|?*]/g, '-');
      const name = '세이프닥_집행내역_' + site + '_' + currentMonthKey + '.xlsx';
      const blob = new Blob([bytes.buffer as ArrayBuffer], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      if (isDesktop()) {
        const reader = new FileReader();
        const payload = await new Promise<string>((resolve,reject) => {
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () => reject(new Error('엑셀 파일을 준비하지 못했습니다.'));
          reader.readAsDataURL(blob);
        });
        if (await saveNativeExcel(name,payload)) alert('엑셀 저장 완료');
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      alert('엑셀 저장 실패. ' + (error instanceof Error ? error.message : String(error)));
    } finally { setExportingExcel(false); }
  };

  // Unique worker roles for photo 공종 category options
  const laborWorkerRoles = [...new Set(workers.map(w => w.role))].filter(Boolean);
  const safetyWorkerRoles = [...new Set(safetyWorkers.map(w => w.role))].filter(Boolean);

  const formatDateToKorean = (dateStr: string) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    return `${y}년 ${parseInt(m)}월 ${parseInt(d)}일`;
  };

  if (!hydrated) return <main className="min-h-screen bg-slate-50 flex items-center justify-center p-8"><div className="bg-white p-8 rounded-xl shadow"><h1 className="text-xl font-bold">세이프닥 자료 불러오기</h1><p className="mt-3">{storageStatus === 'blocked' ? '저장 자료를 읽지 못했습니다. 원본 보호를 위해 자동저장을 중단했습니다. 프로그램을 다시 실행하세요.' : '저장된 자료를 확인하고 있습니다.'}</p>{storageStatus === 'blocked' && <button className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded" onClick={() => location.reload()}>다시 시도</button>}</div></main>;
  return (
    <div className="desktop-shell min-h-screen bg-slate-50 flex flex-col font-sans selection:bg-indigo-100 selection:text-indigo-900 pb-20">
      {isPrinting && <div className="print-busy no-print" role="status">출력을 준비하고 있습니다…</div>}
      {isBackingUp && <div role="status" className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center no-print"><div className="bg-white p-6 rounded-xl shadow text-center"><Loader2 className="animate-spin mx-auto mb-3"/><p className="font-bold">백업 처리 중 · {backupProgress}%</p><p className="text-xs text-slate-500 mt-2">저장 대화상자가 나타나면 파일 경로를 선택하세요.</p></div></div>}
      {/* Top Navigation Bar - Sticky with dedicated status bar for clock */}
      <header className="sticky top-0 z-40 no-print flex flex-col bg-white/90 backdrop-blur-md border-b border-slate-200 shadow-sm transition-all duration-300">
        
        {/* 1. Status Bar (Clock) - Dedicated row to prevent crowding */}
        <div className="w-full bg-slate-50 border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-1.5 flex justify-end">
           <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 tabular-nums tracking-tight">
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span className="workspace-context">{projectInfo.siteName || '새 현장'} · {currentMonthKey}</span><span className="workspace-time">{currentTime}</span><span className="ml-3">{isDesktop() ? 'PC · SQLite' : '웹 · 로컬 저장소'} / {storageStatus === 'saved' ? '저장 완료' : storageStatus === 'error' ? '저장 실패' : '저장 중'}</span>{storageStatus === 'error' && <button className="text-red-600 underline" onClick={() => setSaveRetry(v => v+1)}>다시 저장</button>}
           </div>
        </div>

        {/* 2. Main Header Content */}
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-y-3 gap-x-4">
           
           {/* Left: Logo */}
           <div className="flex items-center gap-3 cursor-pointer group shrink-0 mr-auto" onClick={() => setActiveTab('guide')}>
              <div className="bg-gradient-to-br from-indigo-600 to-violet-700 p-2.5 rounded-xl text-white shadow-lg shadow-indigo-200 group-hover:shadow-indigo-300 group-hover:scale-105 transition-all duration-300">
                 <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="flex flex-col">
                 <h1 className="text-xl font-extrabold text-slate-900 leading-none tracking-tight group-hover:text-indigo-700 transition-colors font-display">
                    세이프닥 <span className="text-indigo-600">SafetyDoc</span>
                 </h1>
                 <p className="text-[10px] font-bold text-slate-400 tracking-widest uppercase mt-0.5">Smart Construction Safety</p>
              </div>
           </div>

           {/* Middle: Tabs (Order 3 on mobile to drop down, Order 2 on desktop to be center) */}
           <div aria-label="업무 메뉴" role="navigation" className="workspace-nav order-3 md:order-2 w-full md:w-auto flex justify-center md:flex-1 overflow-x-auto no-scrollbar mask-gradient md:mask-none">
              <div className="bg-slate-100 p-1 rounded-xl flex gap-1 border border-slate-200/50 shadow-inner min-w-fit">
                <button 
                  onClick={() => { setActiveTab('guide'); window.scrollTo(0, 0); }}
                  aria-current={activeTab === 'guide' ? 'page' : undefined}
                  className={`px-3 md:px-4 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'guide' ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  <HelpCircle className="w-4 h-4"/>
                  <span>가이드</span>
                </button>
                <div className="w-px bg-slate-300/50 my-1.5"></div>
                <button 
                  onClick={() => { setActiveTab('setup'); window.scrollTo(0, 0); }}
                  aria-current={activeTab === 'setup' ? 'page' : undefined}
                  className={`px-3 md:px-4 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'setup' ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  <Layout className="w-4 h-4"/>
                  <span>기본 설정</span>
                </button>
                <button 
                  onClick={() => { setActiveTab('daily'); window.scrollTo(0, 0); }}
                  aria-current={activeTab === 'daily' ? 'page' : undefined}
                  className={`px-3 md:px-4 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'daily' ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  <CalendarCheck className="w-4 h-4"/>
                  <span>일일 관리</span>
                </button>
                <button 
                  onClick={() => { setActiveTab('preview'); window.scrollTo(0, 0); }}
                  aria-current={activeTab === 'preview' ? 'page' : undefined}
                  className={`px-3 md:px-4 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'preview' ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  <FileText className="w-4 h-4"/>
                  <span>보고서</span>
                </button>
              </div>
           </div>

           {/* Right: Actions (Order 2 on mobile to be right, Order 3 on desktop) */}
           <div className="order-2 md:order-3 flex items-center gap-2 shrink-0">
              <Suspense fallback={null}>
                <GeminiAssistant projectInfo={projectInfo} workers={[...workers, ...safetyWorkers]} safetyItems={safetyItems} photos={[...laborPhotos, ...safetyPhotos]} />
              </Suspense>
              
              {/* Data Management Buttons */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button 
                  type="button"
                  onClick={handleBackup}
                  disabled={isBackingUp}
                  className={`p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-white rounded-md transition-all ${isBackingUp ? 'cursor-wait opacity-50' : ''}`}
                  title="데이터 파일 저장 (백업)"
                >
                  {isBackingUp ? <Loader2 className="w-4 h-4 animate-spin text-indigo-600"/> : <Download className="w-4 h-4" />}
                </button>
                <button 
                  type="button"
                  onClick={handleRestoreClick}
                  disabled={isCurrentMonthClosed || isBackingUp}
                  className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-white rounded-md transition-all"
                  title="데이터 파일 불러오기 (복구)"
                >
                  <Upload className="w-4 h-4" />
                </button>
                <input 
                  type="file" 
                  ref={fileInputRef}
                  onChange={handleFileChange} 
                  className="hidden" 
                  accept=".sdoc,.json"
                />
                
                <div className="w-px h-4 bg-slate-300 mx-0.5"></div>
                
                {/* New Month Button */}
                <button 
                  type="button"
                  onClick={handleNewMonth}
                  disabled={isBackingUp || storageStatus !== 'saved'}
                  className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-white rounded-md transition-all"
                  title="새로운 달 작성 (근로자/현장정보 유지, 데이터 초기화)"
                >
                  <FilePlus className="w-4 h-4" />
                </button>
                
                <button 
                  type="button"
                  onClick={handleReset}
                  disabled={isCurrentMonthClosed || isBackingUp}
                  className="p-1.5 text-slate-600 hover:text-red-600 hover:bg-white rounded-md transition-all"
                  title="전체 초기화 (모두 삭제)"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exportingExcel}
                  aria-busy={exportingExcel}
                  className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-md hover:shadow-lg active:scale-95 whitespace-nowrap"
                  title="현장 전체 월간 집행내역 및 증빙사진 Excel 저장"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">{exportingExcel ? 'Excel 작성 중…' : 'Excel'}</span>
                </button>
                {activeTab !== 'preview' && <>
                <button 
                  type="button"
                  onClick={() => handlePrintWithOptions({includeLaborCost: !!workers.length, includeSafetyLabor: !!safetyWorkers.length, includeSafetyItems: !!safetyItems.length})}
                  disabled={isPrinting || !(workers.length || safetyWorkers.length || safetyItems.length)}
                  className={`flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-lg text-sm font-bold transition-all shadow-md hover:shadow-lg active:scale-95 whitespace-nowrap ${isPrinting ? 'opacity-70 cursor-wait' : ''}`}
                  title="자료가 있는 모든 항목 PDF 저장"
                >
                  {isPrinting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                  <span className="hidden sm:inline">{isPrinting ? '준비 중...' : '전체 PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintLaborOnly}
                  disabled={isPrinting || !workers.length}
                  className={`inline-flex items-center px-2.5 py-2 rounded-lg text-xs font-bold border transition-all whitespace-nowrap ${isPrinting ? 'opacity-60 cursor-wait border-slate-200 text-slate-400 bg-slate-100' : 'border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100'}`}
                  title="유도원/감시자만 PDF 저장"
                >
                  유도원
                </button>
                <button
                  type="button"
                  onClick={handlePrintSafetyOnly}
                  disabled={isPrinting || !(safetyWorkers.length || safetyItems.length)}
                  className={`inline-flex items-center px-2.5 py-2 rounded-lg text-xs font-bold border transition-all whitespace-nowrap ${isPrinting ? 'opacity-60 cursor-wait border-slate-200 text-slate-400 bg-slate-100' : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'}`}
                  title="안전시설만 PDF 저장"
                >
                  안전시설
                </button>
                </>}
              </div>
           </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        
        {/* Modern Dashboard Stats (Show in Setup and Daily tabs) */}
        {(activeTab === 'setup' || activeTab === 'daily') && (
          <div className="space-y-6 mb-10 no-print animate-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-50 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500"></div>
               <div className="relative z-10">
                <div className="flex items-center gap-3 mb-2">
                    <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600">
                        <BarChart3 className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">안전관리비 총계</p>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 tracking-tight">{totalCost.toLocaleString()} <span className="text-sm text-slate-400 font-medium">원</span></p>
              </div>
            </div>
             <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-50 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500"></div>
               <div className="relative z-10">
                <div className="flex items-center gap-3 mb-2">
                     <div className="bg-emerald-100 p-2 rounded-lg text-emerald-600">
                        <CalendarCheck className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">인건비 합계</p>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 tracking-tight">{(totalLaborCost + totalSafetyWorkersCost).toLocaleString()} <span className="text-sm text-slate-400 font-medium">원</span></p>
               </div>
            </div>
             <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-24 h-24 bg-orange-50 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500"></div>
               <div className="relative z-10">
                <div className="flex items-center gap-3 mb-2">
                     <div className="bg-orange-100 p-2 rounded-lg text-orange-600">
                        <ShoppingCart className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">시설/재료비 합계</p>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 tracking-tight">{totalMaterialCost.toLocaleString()} <span className="text-sm text-slate-400 font-medium">원</span></p>
               </div>
            </div>
             <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500"></div>
               <div className="relative z-10">
                <div className="flex items-center gap-3 mb-2">
                     <div className="bg-blue-100 p-2 rounded-lg text-blue-600">
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">증빙 사진</p>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 tracking-tight">{totalPhotos} <span className="text-sm text-slate-400 font-medium">장</span></p>
               </div>
            </div>
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-24 h-24 bg-violet-50 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500"></div>
               <div className="relative z-10 space-y-3">
                <div className="flex items-center gap-3 mb-2">
                    <div className="bg-violet-100 p-2 rounded-lg text-violet-600">
                        <BarChart3 className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">누계 집행 현황</p>
                </div>
                <input
                  type="number"
                  value={annualBudget}
                  disabled={isCurrentMonthClosed}
                  onChange={(e) => setAnnualBudget(Number(e.target.value) || 0)}
                  onWheel={(e) => (e.target as HTMLInputElement).blur()}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm text-right font-mono focus:border-violet-500 outline-none bg-white"
                  placeholder="연간 계상액 입력"
                />
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">사진 업로드 품질</label>
                  <select
                    value={uploadQualityPreset}
                    onChange={(e) => setUploadQualityPreset(e.target.value as 'low' | 'balanced' | 'high')}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                  >
                    <option value="low">저용량 (빠름/작은 파일)</option>
                    <option value="balanced">표준 (권장)</option>
                    <option value="high">고품질 (선명/큰 파일)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-bold text-slate-500">
                    <span>집행률</span>
                    <span>{executionRate.toFixed(1)}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-violet-500 transition-all duration-300" style={{ width: `${Math.min(executionRate, 100)}%` }} />
                  </div>
                  <div className="flex justify-between text-xs text-slate-500 pt-1">
                    <span>예산 {annualBudget.toLocaleString()} 원</span>
                    <span>잔액 {remainingBudget.toLocaleString()} 원</span>
                  </div>
                </div>
               </div>
            </div>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
                <div>
                  <h3 className="text-base font-bold text-slate-800">월별 집행 추이</h3>
                  <p className="text-xs text-slate-500 mt-1">{graphTitleDescription} (월 증분 기준)</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-xs font-medium text-slate-400">기준월: {currentMonthKey}</div>
                  {isCurrentMonthClosed ? (
                    <button
                      type="button"
                      onClick={handleReopenCurrentMonth}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 transition-colors"
                    >
                      <LockOpen className="w-3.5 h-3.5" />
                      월 마감 해제
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCloseCurrentMonth}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      월 마감 확정
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">그래프 기준</label>
                  <select
                    value={graphMode}
                    onChange={(e) => setGraphMode(e.target.value as 'recent6' | 'year12' | 'range')}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                  >
                    <option value="recent6">최근 6개월</option>
                    <option value="year12">연간 12개월</option>
                    <option value="range">기간 지정</option>
                  </select>
                </div>

                {graphMode === 'year12' ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">조회 연도</label>
                    <select
                      value={normalizedGraphYear}
                      onChange={(e) => setGraphYear(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                    >
                      {(availableYears.length > 0 ? availableYears : [String(projectInfo.year)]).map(year => (
                        <option key={year} value={year}>{year}년</option>
                      ))}
                    </select>
                  </div>
                ) : graphMode === 'range' ? (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">시작 월</label>
                      <select
                        value={graphRangeStartMonth || normalizedGraphRangeStart}
                        onChange={(e) => setGraphRangeStartMonth(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                      >
                        {(availableMonthKeys.length > 0 ? availableMonthKeys : [currentMonthKey]).map(monthKey => (
                          <option key={monthKey} value={monthKey}>{monthKey}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">종료 월</label>
                      <select
                        value={graphRangeEndMonth || normalizedGraphRangeEnd}
                        onChange={(e) => setGraphRangeEndMonth(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                      >
                        {(availableMonthKeys.length > 0 ? availableMonthKeys : [currentMonthKey]).map(monthKey => (
                          <option key={monthKey} value={monthKey}>{monthKey}</option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <div className="md:col-span-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 font-medium">
                    최근 6개월은 자동으로 최신 월 기준으로 표시됩니다.
                  </div>
                )}
              </div>

              {isCurrentMonthClosed && (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-700">
                  현재 월은 마감 상태입니다{currentMonthClosedAt ? ` · 마감시각 ${currentMonthClosedAt}` : ''}
                  {currentMonthSnapshot?.note ? ` · 메모: ${currentMonthSnapshot.note}` : ''}
                </div>
              )}

              {graphSnapshotsForDisplay.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 py-10 text-center text-sm text-slate-400">
                  아직 저장된 월별 추이 데이터가 없습니다.
                </div>
              ) : (
                <div className="space-y-4">
                  {graphMonthlyRows.map(({ monthKey, snapshot, monthlyLaborCost, monthlySafetyWorkerCost, monthlyMaterialCost, monthlyTotalCost }) => {
                    const isCurrentRow = monthKey === currentMonthKey;
                    const displaySnapshot = isCurrentRow ? currentMonthGraphSnapshot : snapshot;
                    const barBaseAmount = Math.max(monthlyTotalCost, 0);
                    const barWidth = `${Math.max((barBaseAmount / maxGraphDisplayTotal) * 100, barBaseAmount > 0 ? 6 : 0)}%`;
                    const laborRatio = monthlyTotalCost > 0 ? (monthlyLaborCost / monthlyTotalCost) * 100 : 0;
                    const safetyWorkerRatio = monthlyTotalCost > 0 ? (monthlySafetyWorkerCost / monthlyTotalCost) * 100 : 0;
                    const materialRatio = monthlyTotalCost > 0 ? (monthlyMaterialCost / monthlyTotalCost) * 100 : 0;
                    return (
                      <div
                        key={monthKey}
                        className={`grid grid-cols-1 lg:grid-cols-[110px_1fr_160px] gap-3 items-center rounded-2xl px-3 py-2 ${isCurrentRow ? 'bg-indigo-50 border border-indigo-200' : ''}`}
                      >
                        <div className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                          <span>{monthKey}</span>
                          {isCurrentRow && <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded">당월</span>}
                          {displaySnapshot.isClosed && <Lock className="w-3.5 h-3.5 text-emerald-600" />}
                        </div>
                        <div>
                          <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full overflow-hidden flex" style={{ width: barWidth }}>
                              <div className="h-full bg-indigo-500" style={{ width: `${laborRatio}%` }} />
                              <div className="h-full bg-violet-500" style={{ width: `${safetyWorkerRatio}%` }} />
                              <div className="h-full bg-emerald-500" style={{ width: `${materialRatio}%` }} />
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                            <span>유도원 {monthlyLaborCost.toLocaleString()}원</span>
                            <span>안전시설 {monthlySafetyWorkerCost.toLocaleString()}원</span>
                            <span>재료비 {monthlyMaterialCost.toLocaleString()}원</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-extrabold text-slate-900">{monthlyTotalCost.toLocaleString()} 원</div>
                          <div className="text-[11px] text-slate-400 mt-1">사진 {displaySnapshot.photoCount}장</div>
                          {isCurrentRow && <div className="text-[11px] text-indigo-600 font-bold mt-1">당월 금액 (월 증분)</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
              <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-5">
                <div>
                  <h3 className="text-base font-bold text-slate-800">월간 금액 집계 조회</h3>
                  <p className="text-xs text-slate-500 mt-1">원하는 단월 또는 기간 기준으로 집계 금액을 확인합니다.</p>
                </div>
                <div className="text-xs font-medium text-slate-400">조회 기준: {selectedPeriodLabel}</div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">조회 방식</label>
                  <select
                    value={aggregationMode}
                    onChange={(e) => setAggregationMode(e.target.value as 'single' | 'range')}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                  >
                    <option value="single">단월</option>
                    <option value="range">기간</option>
                  </select>
                </div>

                {aggregationMode === 'single' ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">조회 월</label>
                    <select
                      value={normalizedSelectedMonth}
                      onChange={(e) => setSelectedMonth(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                    >
                      {availableMonthKeys.length === 0 ? (
                        <option value={currentMonthKey}>{currentMonthKey}</option>
                      ) : (
                        availableMonthKeys.map(monthKey => (
                          <option key={monthKey} value={monthKey}>{monthKey}</option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">시작 월</label>
                      <select
                        value={rangeStartMonth || normalizedRangeStart}
                        onChange={(e) => setRangeStartMonth(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                      >
                        {availableMonthKeys.length === 0 ? (
                          <option value={currentMonthKey}>{currentMonthKey}</option>
                        ) : (
                          availableMonthKeys.map(monthKey => (
                            <option key={monthKey} value={monthKey}>{monthKey}</option>
                          ))
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">종료 월</label>
                      <select
                        value={rangeEndMonth || normalizedRangeEnd}
                        onChange={(e) => setRangeEndMonth(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-violet-500 outline-none bg-white"
                      >
                        {availableMonthKeys.length === 0 ? (
                          <option value={currentMonthKey}>{currentMonthKey}</option>
                        ) : (
                          availableMonthKeys.map(monthKey => (
                            <option key={monthKey} value={monthKey}>{monthKey}</option>
                          ))
                        )}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {selectedMonthsCount === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 py-8 text-center text-sm text-slate-400">
                  선택한 조건에 해당하는 월간 집계 데이터가 없습니다.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[11px] font-bold text-slate-500">총집행액</div>
                    <div className="text-lg font-extrabold text-slate-900 mt-1">{selectedTotalCost.toLocaleString()} 원</div>
                    <div className="text-[11px] text-slate-500 mt-1">대상월 {selectedMonthsCount}개월</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[11px] font-bold text-slate-500">항목별 합계</div>
                    <div className="text-[11px] text-slate-600 mt-1">유도원 {selectedLaborCost.toLocaleString()} 원</div>
                    <div className="text-[11px] text-slate-600">안전시설 {selectedSafetyWorkerCost.toLocaleString()} 원</div>
                    <div className="text-[11px] text-slate-600">재료비 {selectedMaterialCost.toLocaleString()} 원</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[11px] font-bold text-slate-500">평균/집행률</div>
                    <div className="text-[11px] text-slate-600 mt-1">월평균 {selectedAverageCost.toLocaleString()} 원</div>
                    <div className="text-[11px] text-slate-600">예산대비 {selectedExecutionRate.toFixed(1)}%</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[11px] font-bold text-slate-500">전기 대비</div>
                    <div className={`text-lg font-extrabold mt-1 ${deltaFromPrevious >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {deltaFromPrevious >= 0 ? '+' : ''}{deltaFromPrevious.toLocaleString()} 원
                    </div>
                    <div className={`text-[11px] mt-1 ${deltaFromPrevious >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {deltaRateFromPrevious >= 0 ? '+' : ''}{deltaRateFromPrevious.toFixed(1)}%
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {isCurrentMonthClosed && (activeTab === 'setup' || activeTab === 'daily') && <div className="p-5 bg-amber-50 border border-amber-200 rounded-xl">마감된 월의 입력은 잠겨 있습니다. 수정이 필요하면 월 마감 해제 후 진행하세요.</div>}
        {/* Setup Tab */}
        {activeTab === 'setup' && !isCurrentMonthClosed && (
          <div className="space-y-8 animate-in fade-in duration-300">
            <ProjectHeader info={projectInfo} onChange={next => {
              if (getMonthKey(next.year, next.month) !== currentMonthKey && (Object.keys(attendance).length || Object.keys(safetyAttendance).length || safetyItems.length || laborPhotos.length || safetyPhotos.length)) { alert('월별 자료 혼입을 방지하기 위해 백업 후 새 달 작성 기능을 이용하세요.'); return; }
              if (getMonthKey(next.year, next.month) !== currentMonthKey && monthlySnapshots[getMonthKey(next.year, next.month)]?.isClosed) { alert('이미 마감된 월입니다. 해당 월 백업에서 확인하세요.'); return; }
              setProjectInfo(next);
            }} />

            {/* Global Collapse/Expand Controller for Setup Tab (스크롤 압박 해소) */}
            <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200/50 shadow-sm no-print">
              <div className="text-xs font-bold text-slate-500 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse"></span>
                <span>설정 탭 화면 구성 관리 (접기/펼치기)</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setLaborCollapsed(false);
                    setSafetyWorkersCollapsed(false);
                    setSafetyItemsCollapsed(false);
                    setLaborPhotosCollapsed(false);
                    setSafetyPhotosCollapsed(false);
                  }}
                  className="px-3 py-1.5 text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg border border-indigo-100 transition-colors"
                >
                  모든 섹션 펼치기
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLaborCollapsed(true);
                    setSafetyWorkersCollapsed(true);
                    setSafetyItemsCollapsed(true);
                    setLaborPhotosCollapsed(true);
                    setSafetyPhotosCollapsed(true);
                  }}
                  className="px-3 py-1.5 text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg border border-slate-200 transition-colors"
                >
                  모든 섹션 접기
                </button>
              </div>
            </div>

            <LaborCostTable
              workers={workers}
              setWorkers={setWorkers}
              attendance={attendance}
              attendanceRole={attendanceRole}
              onMoveWorker={moveWorkerToSafety}
              moveLabel="→ 안전시설로 이동"
              onDeleteWorker={deleteWorkerFromLabor}
              onResetAttendance={() => {setAttendance({}); setAttendanceRole({});}}
              isCollapsed={laborCollapsed}
              onCollapseChange={setLaborCollapsed}
            />

            {/* Worker Transfer Divider */}
            <div className="flex items-center gap-4 no-print">
              <div className="flex-1 h-px bg-slate-200"></div>
              <div className="flex items-center gap-2 text-xs font-bold text-slate-500 bg-amber-50 border border-amber-200 px-4 py-2 rounded-full">
                <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                <span>각 근로자 카드의 이동 버튼으로 섹션 간 이동 가능</span>
              </div>
              <div className="flex-1 h-px bg-slate-200"></div>
            </div>

            <LaborCostTable
              workers={safetyWorkers}
              setWorkers={setSafetyWorkers}
              attendance={safetyAttendance}
              attendanceRole={safetyAttendanceRole}
              sectionTitle="안전시설 인건비 근로자 산출 정보"
              reportTitle="안전시설 인건비 근로자 증빙 양식"
              onMoveWorker={moveWorkerToLabor}
              moveLabel="← 유도원으로 이동"
              onDeleteWorker={deleteWorkerFromSafety}
              onResetAttendance={() => {setSafetyAttendance({}); setSafetyAttendanceRole({});}}
              isCollapsed={safetyWorkersCollapsed}
              onCollapseChange={setSafetyWorkersCollapsed}
            />
            <SafetyCostTable
              items={safetyItems}
              setItems={setSafetyItems}
              isCollapsed={safetyItemsCollapsed}
              onCollapseChange={setSafetyItemsCollapsed}
            />

            {/* Labor Photos in Setup Tab for Transfer */}
            <PhotoLedger
              dateOrder={photoDateOrder}
              photos={laborPhotos}
              setPhotos={setLaborPhotos}
              workers={workers}
              attendance={attendance}
              attendanceRole={attendanceRole}
              year={projectInfo.year}
              month={projectInfo.month}
              title="유도원 및 감시자 인건비 증빙 사진"
              categoryOptions={Array.from(new Set([...WORKER_ROLES, ...workers.map(w => w.role).filter(Boolean)])).filter(role => !/안전\s*시설|안전반장/.test(role))}
              uploadQualityPreset={uploadQualityPreset}
              isCollapsed={laborPhotosCollapsed}
              onCollapseChange={setLaborPhotosCollapsed}
            />

            {/* Photo Transfer Divider */}
            <div className="flex items-center gap-4 no-print">
              <div className="flex-1 h-px bg-slate-200"></div>
              <div className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 bg-amber-50 border border-amber-200 px-4 py-2 rounded-full">
                  <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                  <span>사진 이동</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      if (laborPhotos.length === 0) { alert('유도원/감시자 증빙 사진이 없습니다.'); return; }
                      if (confirm(`유도원/감시자 증빙 사진 ${laborPhotos.length}장을 모두 안전시설 증빙사진으로 이동하시겠습니까?`)) {
                        setSafetyPhotos(prev => [...prev, ...laborPhotos]);
                        setLaborPhotos([]);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 rounded-lg border border-amber-200 transition-colors"
                  >
                    전체 → 안전시설로
                  </button>
                  <button
                    onClick={() => {
                      if (safetyPhotos.length === 0) { alert('안전시설 증빙 사진이 없습니다.'); return; }
                      if (confirm(`안전시설 증빙 사진 ${safetyPhotos.length}장을 모두 유도원/감시자 증빙사진으로 이동하시겠습니까?`)) {
                        setLaborPhotos(prev => [...prev, ...safetyPhotos]);
                        setSafetyPhotos([]);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 rounded-lg border border-amber-200 transition-colors"
                  >
                    ← 유도원으로 전체
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 bg-red-50 border border-red-200 px-4 py-2 rounded-full mt-1">
                  <Trash2 className="w-4 h-4 text-red-500" />
                  <span>증빙사진 전체삭제</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      if (laborPhotos.length === 0) { alert('유도원/감시자 증빙 사진이 없습니다.'); return; }
                      if (confirm(`유도원/감시자 증빙 사진 ${laborPhotos.length}장을 모두 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) {
                        laborPhotos.forEach(p => { if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl); });
                        setLaborPhotos([]);
                      }
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-red-100 text-red-700 hover:bg-red-200 rounded-lg border border-red-200 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    유도원 사진 전체삭제
                  </button>
                  <button
                    onClick={() => {
                      if (safetyPhotos.length === 0) { alert('안전시설 증빙 사진이 없습니다.'); return; }
                      if (confirm(`안전시설 증빙 사진 ${safetyPhotos.length}장을 모두 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) {
                        safetyPhotos.forEach(p => { if (p.fileUrl && p.fileUrl.startsWith('blob:')) URL.revokeObjectURL(p.fileUrl); });
                        setSafetyPhotos([]);
                      }
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-red-100 text-red-700 hover:bg-red-200 rounded-lg border border-red-200 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    안전시설 사진 전체삭제
                  </button>
                </div>
              </div>
              <div className="flex-1 h-px bg-slate-200"></div>
            </div>

            <PhotoLedger
              facilityDates
              dateOrder={photoDateOrder}
              orderControl={photoOrderControl}
              photos={safetyPhotos}
              setPhotos={setSafetyPhotos}
              workers={safetyWorkers}
              attendance={safetyAttendance}
              attendanceRole={safetyAttendanceRole}
              year={projectInfo.year}
              month={projectInfo.month}
              title="안전시설 인건비 증빙 사진"
              categoryOptions={Array.from(new Set([...WORKER_ROLES, ...safetyWorkers.map(w => w.role).filter(Boolean)]))}
              uploadQualityPreset={uploadQualityPreset}
              isCollapsed={safetyPhotosCollapsed}
              onCollapseChange={setSafetyPhotosCollapsed}
            />
            
            <div className="bg-gradient-to-r from-indigo-50 to-white p-6 rounded-2xl border border-indigo-100 text-sm text-indigo-900 flex items-start gap-4 shadow-sm">
              <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600 shrink-0">
                  <CalendarCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="font-bold text-lg mb-1">다음 단계 안내</p>
                <p className="text-indigo-700 leading-relaxed">
                    근로자 및 안전물품 등록이 완료되셨나요?<br/>
                    상단 탭의 <span className="font-bold bg-white px-2 py-0.5 rounded border border-indigo-200 mx-1 shadow-sm">일일 관리</span> 메뉴로 이동하여 날짜별 공수와 작업 사진을 입력해주세요.
                </p>
              </div>
              <div className="ml-auto self-center">
                  <button onClick={() => setActiveTab('daily')} className="flex items-center gap-1 text-indigo-600 font-bold hover:underline">
                      이동하기 <ChevronRight className="w-4 h-4" />
                  </button>
              </div>
            </div>
            
            <div className="flex items-center gap-2 text-xs text-slate-500 justify-center bg-slate-50 p-3 rounded-lg border border-slate-100">
                <Save className="w-4 h-4 text-indigo-400" />
                <span>문서와 사진이 함께 자동저장됩니다. 저장 상태를 확인하고 정기적으로 백업하세요.</span>
            </div>
          </div>
        )}

        {/* Daily Input Tab */}
        {activeTab === 'daily' && !isCurrentMonthClosed && (
          <ErrorBoundary fallbackTitle="일일관리 탭을 불러오는 중 문제가 발생했습니다.">
            <DailyLogManager orderControl={photoOrderControl} 
              workers={workers}
              attendance={attendance}
              setAttendance={setAttendance}
              attendanceRole={attendanceRole}
              setAttendanceRole={setAttendanceRole}
              photos={laborPhotos}
              setPhotos={setLaborPhotos}
              safetyPhotos={safetyPhotos}
              setSafetyPhotos={setSafetyPhotos}
              year={projectInfo.year}
              month={projectInfo.month}
              safetyWorkers={safetyWorkers}
              safetyAttendance={safetyAttendance}
              setSafetyAttendance={setSafetyAttendance}
              safetyAttendanceRole={safetyAttendanceRole}
              setSafetyAttendanceRole={setSafetyAttendanceRole}
              uploadQualityPreset={uploadQualityPreset}
              laborCategoryOptions={Array.from(new Set([...WORKER_ROLES, ...workers.map(w => w.role).filter(Boolean)]))}
            />
          </ErrorBoundary>
        )}

        {/* Guide Tab */}
        {activeTab === 'guide' && (
          <Suspense fallback={null}>
            <UserGuide onOpen={tab => { setActiveTab(tab); window.scrollTo(0,0); }} />
          </Suspense>
        )}

        {/* Report Preview Tab */}
        {activeTab === 'preview' && (
          <div id="report-preview" onClick={e => {
            const role = (e.target as HTMLElement).closest('button[data-signature-role]')?.getAttribute('data-signature-role');
            if (role === 'manager' || role === 'safetyManager') setSignatureEditor(role);
          }}>
            {/* Print Options Toolbar */}
            <section className="report-tools no-print" aria-label="출력 설정">
              <div><h2>보고서 출력</h2><p>{projectInfo.siteName || '현장 미지정'} · {currentMonthKey} · A4 세로</p></div>
              {photoOrderControl}
              <div className="report-actions">
                <button disabled={isPrinting || !!layoutError || (!showLaborCost && !showSafetyCost)} onClick={() => handlePrintWithOptions({ includeLaborCost: showLaborCost, includeSafetyLabor: showSafetyLabor, includeSafetyItems: showSafetyItems, paper: true })}>인쇄</button>
                <button className="primary" disabled={isPrinting || !!layoutError || (!showLaborCost && !showSafetyCost)} onClick={handlePrint}>{isPrinting ? '출력 준비 중…' : '선택 항목 PDF 저장'}</button>
              </div>
              <div className="report-filters">
                <label><input type="checkbox" disabled={!workers.length} checked={showLaborCost} onChange={e => setShowLaborCost(e.target.checked)} />유도원·감시자</label>
                <label><input type="checkbox" disabled={!safetyWorkers.length} checked={showSafetyLabor} onChange={e => setShowSafetyCost(e.target.checked)} />안전시설 인건비</label>
                <label><input type="checkbox" disabled={!safetyItems.length} checked={showSafetyItems} onChange={e => setShowSafetyItems(e.target.checked)} />안전시설 재료비</label>
                <span role="status">{printNotice}</span>
              </div>
              <fieldset className="sig-tools"><legend>갑지 서명</legend>
                <button type="button" onClick={() => setSignatureEditor('safetyManager')}>작성자 서명 편집</button>
                <button type="button" onClick={() => setSignatureEditor('manager')}>청구인 서명 편집</button>
              </fieldset>
            </section>
            {signatureEditor && <SignatureEditor role={signatureEditor} info={projectInfo} onChange={setProjectInfo} onClose={() => setSignatureEditor(null)}/>}
            <ReportBook onLayoutError={setLayoutError} site={projectInfo.siteName} month={currentMonthKey}>
            {/* ===== 갑지 1: 유도원 및 감시자 인건비 (Front Sheet – Page 1) ===== */}
            {showLaborCost && (
            <div data-section="cover" data-title="유도원·감시자 청구서">
             <div className="print-safe-body p-[10mm] md:p-[15mm] h-full flex flex-col">
                <div className="print-safe-inner border-2 border-slate-900 p-1 flex-1">
                  <div className="print-safe-inner border border-slate-600 h-full p-8 relative">
                    
                    <ProjectHeader info={projectInfo} onChange={setProjectInfo} readOnly />
                    {monthlySummary}
                    
                    {/* 유도원 및 감시자 인건비 요약 (갑지 1) */}
                    <div className="mb-8 break-inside-avoid">
                      <h3 className="text-lg font-bold mb-3 flex items-center gap-2 text-slate-800">
                        <span className="w-1.5 h-6 bg-slate-800 inline-block rounded-sm"></span>
                        안전관리비 사용 내역 요약
                      </h3>
                      <div className="border border-slate-400 text-sm">
                        <div className="grid grid-cols-12 bg-slate-100 border-b border-slate-400 font-bold text-center">
                          <div className="col-span-1 border-r border-slate-300 p-2">번호</div>
                          <div className="col-span-5 border-r border-slate-300 p-2">구 분</div>
                          <div className="col-span-4 border-r border-slate-300 p-2">금 액 (원)</div>
                          <div className="col-span-2 p-2">비 고</div>
                        </div>
                        <div className="grid grid-cols-12 border-b border-slate-200 text-center items-center">
                          <div className="col-span-1 border-r border-slate-300 p-2 font-bold bg-slate-50">1</div>
                          <div className="col-span-5 border-r border-slate-300 p-2 text-left pl-3">유도원 및 감시자 인건비</div>
                          <div className="col-span-4 border-r border-slate-300 p-2 text-right pr-3 font-bold">{printPeriodLaborCost.toLocaleString()}</div>
                          <div className="col-span-2 p-2 text-xs text-slate-500">인건비 상세</div>
                        </div>
                        <div className="grid grid-cols-12 bg-slate-100 font-bold border-t border-slate-400 text-center items-center">
                          <div className="col-span-6 border-r border-slate-300 p-2">합 계</div>
                          <div className="col-span-4 border-r border-slate-300 p-2 text-right pr-3 text-indigo-900">{printPeriodLaborCost.toLocaleString()}</div>
                          <div className="col-span-2 p-2"></div>
                        </div>
                      </div>
                    </div>
                    
                    {/* Signature Section – ends 갑지 1 */}
                    <div className="mt-12 text-center pt-6 print:mt-8 break-inside-avoid">
                      <p className="text-xl font-bold mb-8 tracking-wider font-serif">위와 같이 산업안전보건관리비(유도원 및 감시자 인건비) 사용내역을 청구합니다.</p>
                      <div className="flex flex-col items-end pr-8 gap-3">
                         <p className="text-lg font-serif font-bold mb-4">{formatDateToKorean(projectInfo.reportDate)}</p>
                         <div className="text-right space-y-3">
                           {/* Safety Manager Signature (작성자) */}
                           <div className="flex items-center justify-end gap-4">
                              <span className="font-bold text-lg font-serif">작 성 자 (안전팀장) :</span>
                              <ReportSignature role="safetyManager" name={projectInfo.safetyManagerName} image={projectInfo.safetyManagerSignature} style={projectInfo.safetyManagerSignatureStyle} />
                           </div>

                           {/* Manager Signature (청구인) */}
                           <div className="flex items-center justify-end gap-4">
                              <span className="font-bold text-lg font-serif">청 구 인 (현장소장) :</span>
                              <ReportSignature role="manager" name={projectInfo.managerName} image={projectInfo.managerSignature} style={projectInfo.managerSignatureStyle} />
                           </div>
                         </div>
                      </div>
                    </div>
                  </div>
                </div>
             </div>
            </div>
            )}

            {/* ===== 첨부 1: 유도원 및 감시자 인건비 제출 증빙 양식 (Attachment 1) ===== */}
            {showLaborCost && (
            <div data-section="detail" data-title="유도원·감시자 인건비 상세">
              <div className="p-[10mm] md:p-[15mm]">
                <div className="border-2 border-slate-900 p-1">
                  <div className="border border-slate-600 p-8">
                    <div className="border-b-2 border-slate-900 pb-3 mb-6 text-center break-inside-avoid">
                      <p className="text-xs font-bold text-slate-500 tracking-widest uppercase mb-1">【 첨 부 1 】</p>
                      <p className="text-sm text-slate-500">{projectInfo.siteName} &nbsp;|&nbsp; {printPeriodLabel}</p>
                    </div>
                      <LaborCostTable
                      workers={workers}
                      setWorkers={setWorkers}
                      attendance={attendance}
                      attendanceRole={attendanceRole}
                      year={projectInfo.year}
                      month={projectInfo.month}
                      readOnly
                    />

                    {/* 기간 출력 시: 기간 누계 인건비 산출 정보 */}

                  </div>
                </div>
              </div>
            </div>
            )}

            {/* ===== 갑지 2: 안전시설 인건비 (Front Sheet – Page 2) ===== */}
            {showSafetyCost && (
              <div data-section="cover" data-title="안전시설 청구서">
               <div className="print-safe-body p-[10mm] md:p-[15mm] h-full flex flex-col">
                  <div className="print-safe-inner border-2 border-slate-900 p-1 flex-1">
                    <div className="print-safe-inner border border-slate-600 h-full p-8 relative">
                      
                      <ProjectHeader info={projectInfo} onChange={setProjectInfo} readOnly />
                      {!showLaborCost && monthlySummary}
                      
                      {/* 안전시설 인건비 요약 (갑지 2) */}
                      <div className="mb-8 break-inside-avoid">
                        <h3 className="text-lg font-bold mb-3 flex items-center gap-2 text-slate-800">
                          <span className="w-1.5 h-6 bg-slate-800 inline-block rounded-sm"></span>
                          안전관리비 사용 내역 요약
                        </h3>
                        <div className="border border-slate-400 text-sm">
                          <div className="grid grid-cols-12 bg-slate-100 border-b border-slate-400 font-bold text-center">
                            <div className="col-span-1 border-r border-slate-300 p-2">번호</div>
                            <div className="col-span-5 border-r border-slate-300 p-2">구 분</div>
                            <div className="col-span-4 border-r border-slate-300 p-2">금 액 (원)</div>
                            <div className="col-span-2 p-2">비 고</div>
                          </div>
                          {showSafetyLabor && (
                          <div className="grid grid-cols-12 border-b border-slate-200 text-center items-center">
                            <div className="col-span-1 border-r border-slate-300 p-2 font-bold bg-slate-50">1</div>
                            <div className="col-span-5 border-r border-slate-300 p-2 text-left pl-3">안전시설 인건비 (근로자)</div>
                            <div className="col-span-4 border-r border-slate-300 p-2 text-right pr-3 font-bold">{printPeriodSafetyWorkerCost.toLocaleString()}</div>
                            <div className="col-span-2 p-2 text-xs text-slate-500">인건비 상세</div>
                          </div>
                          )}
                          {showSafetyItems && (
                          <div className="grid grid-cols-12 border-b border-slate-200 text-center items-center">
                            <div className="col-span-1 border-r border-slate-300 p-2 font-bold bg-slate-50">{showSafetyLabor ? 2 : 1}</div>
                            <div className="col-span-5 border-r border-slate-300 p-2 text-left pl-3">안전시설 재료비</div>
                            <div className="col-span-4 border-r border-slate-300 p-2 text-right pr-3 font-bold">{printPeriodMaterialCost.toLocaleString()}</div>
                            <div className="col-span-2 p-2 text-xs text-slate-500">재료비 상세</div>
                          </div>
                          )}
                          <div className="grid grid-cols-12 bg-slate-100 font-bold border-t border-slate-400 text-center items-center">
                            <div className="col-span-6 border-r border-slate-300 p-2">합 계</div>
                            <div className="col-span-4 border-r border-slate-300 p-2 text-right pr-3 text-indigo-900">{((showSafetyLabor ? printPeriodSafetyWorkerCost : 0) + (showSafetyItems ? printPeriodMaterialCost : 0)).toLocaleString()}</div>
                            <div className="col-span-2 p-2"></div>
                          </div>
                        </div>
                      </div>
                      
                      {/* Signature Section – ends 갑지 2 */}
                      <div className="mt-12 text-center pt-6 print:mt-8 break-inside-avoid">
                        <p className="text-xl font-bold mb-8 tracking-wider font-serif">위와 같이 산업안전보건관리비({[showSafetyLabor && '안전시설 인건비', showSafetyItems && '안전시설 재료비'].filter(Boolean).join(' · ')}) 사용내역을 청구합니다.</p>
                        <div className="flex flex-col items-end pr-8 gap-3">
                           <p className="text-lg font-serif font-bold mb-4">{formatDateToKorean(projectInfo.reportDate)}</p>
                           <div className="text-right space-y-3">
                             {/* Safety Manager Signature (작성자) */}
                             <div className="flex items-center justify-end gap-4">
                                <span className="font-bold text-lg font-serif">작 성 자 (안전팀장) :</span>
                                <ReportSignature role="safetyManager" name={projectInfo.safetyManagerName} image={projectInfo.safetyManagerSignature} style={projectInfo.safetyManagerSignatureStyle} />
                             </div>

                             {/* Manager Signature (청구인) */}
                             <div className="flex items-center justify-end gap-4">
                                <span className="font-bold text-lg font-serif">청 구 인 (현장소장) :</span>
                                <ReportSignature role="manager" name={projectInfo.managerName} image={projectInfo.managerSignature} style={projectInfo.managerSignatureStyle} />
                             </div>
                           </div>
                        </div>
                      </div>
                    </div>
                  </div>
               </div>
              </div>
            )}

            {/* ===== 첨부 1 (갑지 2 소속): 안전시설 인건비 집행 상세 내역 (Attachment) ===== */}
            {showSafetyCost && (
              <div data-section="detail" data-title="안전시설 집행 상세">
                <div className="p-[10mm] md:p-[15mm]">
                  <div className="border-2 border-slate-900 p-1">
                    <div className="border border-slate-600 p-8">
                      <div className="border-b-2 border-slate-900 pb-3 mb-6 text-center break-inside-avoid">
                        <p className="text-xs font-bold text-slate-500 tracking-widest uppercase mb-1">【 첨 부 1 】</p>
                        <p className="text-sm text-slate-500">{projectInfo.siteName} &nbsp;|&nbsp; {printPeriodLabel}</p>
                      </div>
                      {showSafetyLabor && (
                        <LaborCostTable
                          workers={safetyWorkers}
                          setWorkers={setSafetyWorkers}
                          attendance={safetyAttendance}
                          attendanceRole={safetyAttendanceRole}
                          year={projectInfo.year}
                          month={projectInfo.month}
                          reportTitle="안전시설 인건비 근로자 증빙 양식"
                          includeAllWorkersInReport
                          readOnly
                        />
                      )}
                      {showSafetyItems && (
                      <SafetyCostTable 
                        items={safetyItems}
                        setItems={setSafetyItems}
                        readOnly
                      />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {[
              { enabled: showLaborCost, photos: laborPhotos, title: '유도원 및 감시자 인건비 증빙 사진대지' },
              { enabled: showSafetyCost, photos: safetyPhotos, title: '안전시설 증빙 사진대지' },
            ].filter(group => group.enabled && group.photos.length > 0).map(group => (
              <EvidenceSheets order={photoDateOrder} key={group.title} photos={group.photos} title={group.title} site={projectInfo.siteName} month={currentMonthKey} />
            ))}
            </ReportBook>
          </div>
        )}

        {/* Footer */}
        {activeTab !== 'preview' && (
          <div className="text-center mt-12 py-8 border-t border-slate-200 text-slate-400 text-xs font-medium uppercase tracking-wide flex flex-col items-center gap-2">
            <span>&copy; {new Date().getFullYear()} SafetyDoc Pro. All rights reserved. Construction Safety Management Solution.</span>
          </div>
        )}
      </main>

      <RestoreOptionsModal
        hasWorkspaceData={hasWorkspaceData}
        replaceWorkspace={replaceWorkspace}
        destinationLabel={`${backupInfo?.siteName || '현장 미입력'} · ${backupMonth || monthScope}`}
        isOpen={restoreModalState !== null}
        fileName={restoreModalState?.fileName || ''}
        summary={restoreModalState?.summary || {
          siteName: '',
          workerCount: 0,
          laborAttendanceDays: 0,
          laborPhotoCount: 0,
          safetyWorkerCount: 0,
          safetyAttendanceDays: 0,
          safetyPhotoCount: 0,
          safetyItemCount: 0,
        }}
        selections={restoreModalState?.selections || {
          mode: 'overwrite',
          restoreLabor: false,
          restoreLaborAttendance: false,
          restoreLaborPhotos: false,
          restoreSafety: false,
          restoreSafetyAttendance: false,
          restoreSafetyPhotos: false,
        }}
        onChange={(next) => setRestoreModalState(prev => prev ? { ...prev, selections: next } : prev)}
        onClose={() => setRestoreModalState(null)}
        onConfirm={applyRestoreSelections}
      />

      {/* Floating Back to Top Button (맨 위로 이동 - 스크롤 압박 해소) */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-6 right-6 z-50 p-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-full shadow-lg hover:shadow-xl hover:scale-110 active:scale-95 transition-all duration-300 animate-in fade-in slide-in-from-bottom-4 no-print flex items-center justify-center border border-indigo-500"
          title="맨 위로 이동"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
      )}
    </div>
  );
}

export default App;

