import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Router } from '@angular/router';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { auditTime, firstValueFrom, forkJoin, of, Subscription } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { HttpErrorResponse } from '@angular/common/http';
import { Agente, CalendarModule, FranjaHoraria, Turno } from '../../core/models/models';
import { contrastTextColor } from '../../shared/color-utils';
import { combineCodesByInitial, deduplicateInitials, normalizeTurnoCode } from '../../shared/utils/turno-code-parser';
import { AgentesService } from '../../core/services/agentes.service';
import { AsignacionesService } from '../../core/services/asignaciones.service';
import { TurnosService } from '../../core/services/turnos.service';
import { CalendarRefreshService } from '../../core/services/calendar-refresh.service';
import { AsignacionesCalendarioService } from '../../core/services/asignaciones-calendario.service';
import { CambiosTurnoService } from '../../core/services/cambios-turno.service';
import { OperatorOrderService } from '../../core/services/operator-order.service';
import { FranjasHorariasService } from '../../core/services/franjas-horarias.service';
import { CalendarioCompartirService } from '../../core/services/calendario-compartir.service';
import {
    CALENDAR_MODULE_KEYS,
    CALENDAR_MODULES,
    DEFAULT_CALENDAR_MODULE,



} from '../../core/models/calendar-modules';
import { AsignacionCalendario, ShiftClass } from '../../core/models/models';

const MONTHS_ES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const WEEKDAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

@Component({
    selector: 'app-asignacion',
    standalone: true,
    imports: [CommonModule, FormsModule, RouterModule],
    templateUrl: './asignacion.component.html',
    styleUrls: ['./asignacion.component.css']
})
export class AsignacionComponent implements OnInit, OnDestroy {
    readonly calendarModules = CALENDAR_MODULES;
    readonly calendarModulesVisibles = CALENDAR_MODULES.filter((m) => m.key !== 'supervisores');
    readonly contrastTextColor = contrastTextColor;

    activeModule: CalendarModule = DEFAULT_CALENDAR_MODULE;
    activeModuleLabel = 'Turnos';

    turnos: Turno[] = [];
    turnosPorId: Record<number, Turno> = {};
    turnosPorModulo: Partial<Record<CalendarModule, Turno[]>> = {};
    private turnosModuloCargando = new Set<CalendarModule>();
    private turnosModuloIntentado = new Set<CalendarModule>();
    modoAsignacionMultiple: 'simple' | 'doble' = 'simple';
    turnosRapidosSeleccionados: Array<{ turnoId: number; modulo: CalendarModule }> = [];
    agentes: Agente[] = [];
    agentesActivosPorId: Record<number, boolean> = {};

    selectedYear: number = new Date().getFullYear();
    selectedMonth: number = new Date().getMonth() + 1;
    months = Array.from({ length: 12 }, (_, i) => i + 1);
    calendarAnimClass: '' | 'month-shift-forward' | 'month-shift-backward' = '';
    daysInMonthCacheado: number[] = [];
    coberturaFranjasCacheado: Array<{ franja: FranjaHoraria; counts: number[] }> = [];

    cargando = false;
    mostrandoProgresoBulk = false;
    progresoBulkPct = 0;
    progresoBulkTexto = '';
    mostrandoModalAlcance = false;
    mostrandoModalDia = false;
    mostrandoModalCambiosTurno = false;
    mostrandoModalTipoCambioRapido = false;
    modoCambioTurnoActivo = false;
    modoDiaIncompletoActivo = false;
    private daysInMonthByYearMonthCache: Record<string, number[]> = {};
    private datosBaseInicializados = false;
    private reglasCalendarioLoadedAt = 0;
    mesCambioTurnos = new Date().getMonth() + 1;
    diaCambioTurnos = 1;
    busquedaOperadorCambioTurno = '';
    operadorCambioTurnoSeleccionadoId: number | null = null;
    alcanceSeleccionado: 'mes' | 'anio' = 'mes';
    accionPendiente: 'eliminar_calendario' | null = null;
    guardandoModalDia = false;
    mostrandoModalCorreoCalendario = false;
    correoDestinatarios = '';
    correoAsunto = '';
    enviandoCorreoCalendario = false;
    destinatariosSugeridosCorreo: string[] = [];
    cargandoDestinatariosCorreo = false;
    nuevoDestinatarioCorreo = '';
    correoModalError = '';
    readonly correoRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    filtroModuloAgentes: '' | CalendarModule = '';
    busquedaAgenteModulo = '';
    mostrarPanelTipoAsignacion = true;

    mostrandoAsignarModulos = false;
    operadoresSeleccionadosModulos: Record<number, boolean> = {};
    calendariosSeleccionadosModulos: Record<string, boolean> = {};
    guardandoAsignacionModulos = false;
    retirandoCalendariosPorAgente: Record<number, boolean> = {};
    advertenciasPertenenciaModulos: Array<{ agenteId: number; mensaje: string }> = [];
    notificacionesModulos: string[] = [];
    vistaModulosOperadorId: number | null = null;
    asignacionesPorAgenteModulos: Record<number, AsignacionCalendario[]> = {};
    modulosMesInicio = 1;
    modulosMesFin = 12;
    pasoAsignarModulos: 'seleccion' | 'detalle' = 'seleccion';
    modulosMesSeleccionadoDetalle: number | null = null;
    modulosMesAsignadoConfirmado: number | null = null;
    modulosDiasSeleccionados: Record<string, boolean> = {};
    modulosTurnoSeleccionadoPorCalendario: Record<string, number | null> = {};
    modulosTipoSobretiempo: 'extra' | 'suplementaria' | 'nocturna' = 'suplementaria';
    sobretiempoMarcadores: Record<string, string> = {};
    codigosModulosSecundariosPorDia: Record<string, string[]> = {};
    asignacionesModulosSecundariosPorDia: Record<string, Array<{ modulo: CalendarModule; turnoId: number }>> = {};
    private codigosSecundariosVersion = 0;
    sobretiempoRegistrosPorDia: Record<string, any> = {};
    celdasSeleccionadasTurnos = new Set<string>();
    private ultimaCeldaSeleccionManual: { agente: Agente; dia: number } | null = null;
    private esperandoAperturaModalSeleccion = false;
    private objetivosSeleccionSnapshot: Array<{ agenteId: number; dia: number }> = [];
    mostrandoModalOperadorInactivo = false;
    operadorInactivoDetalle: { nombre: string; meses: string[] } = { nombre: '', meses: [] };
    mostrandoModalDiaIncompleto = false;
    guardandoModalDiaIncompleto = false;
    modalDiaIncompleto = {
        agenteId: null as number | null,
        agenteNombre: '',
        anio: 0,
        mes: 0,
        dia: 0,
        moduloCalendario: DEFAULT_CALENDAR_MODULE as CalendarModule,
        turnoId: null as number | null,
        turnoCodigo: '',
        turnoHoraInicio: '',
        turnoHoraFin: '',
        duracionTurnoMin: 0,
        franjaNombre: '',
        franjaHoraInicio: '',
        franjaHoraFin: '',
        coberturaFranjaMin: 0,
        horaInicioReal: '',
        horaFinReal: '',
        horaSalidaEsperada: '',
        turnoInicioBaseMin: 0,
        maxTrabajoMin: 0,
        error: '',
    };


    mostrandoModalCrearCalendario = false;
    creandoCalendario = false;
    suprimirAutoOpenCalendario = false;
    wizardCompactView = false;
    claseTurnoCreacion: ShiftClass = '4-2';
    wizardScopeCreacion: 'mensual' | 'anual' = 'mensual';
    wizardMesObjetivo: number | null = null;
    wizardMesDesplegado: number | null = null;
    wizardDiasSeleccionados = new Set<number>();
    wizardCeldasSeleccionadasPaso3 = new Set<string>(); // key: agenteId-dia
    wizardPaso3CambiosOriginales: Record<string, number | null> = {};
    wizardTurnoAsignar: number | null = null;
    wizardOperadoresModulo: Record<CalendarModule, Record<number, boolean>> = {
        turnos: {},
        supervisores: {},
        sobretiempos: {},
        subsistencias: {},
        vacaciones: {},
        bitacora: {},
        reclamos_en_linea: {},
        servicios_en_linea: {},
    };
    wizardReglasTurnoModulo: Array<{
        turnoCodigo: string;
        turnoCodigoNorm: string;
        modulosDestino: Array<'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea'>;
        operadoresIds: number[];
    }> = [];
    wizardReglaTurnoCodigo = '';
    wizardReglaModulosDestino: Record<'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea', boolean> = {
        bitacora: true,
        reclamos_en_linea: false,
        servicios_en_linea: false,
    };
    wizardReglaOperadores: Record<number, boolean> = {};
    wizardMesesReglas: Record<number, boolean> = {};
    wizardIncluirSupervisoresTurnos = false;
    wizardModuloObjetivoPaso3: CalendarModule = DEFAULT_CALENDAR_MODULE;
    wizardOperadorTurnosId: number | null = null;
    wizardGuardandoTurnosOperador = false;
    wizardCargandoTurnosOperador = false;
    wizardTurnosGuardadosPorOperador: Record<number, number> = {};
    moduloSeleccionRapidaTipoAsignacion: CalendarModule = DEFAULT_CALENDAR_MODULE;
    wizardCoberturaObjetivoLaborables = 11;
    wizardCoberturaObjetivoFinSemana = 11;
    readonly wizardCoberturaFranjasLaborables: number[] = [11, 3, 5, 7, 6, 4];
    readonly wizardCoberturaFranjasFinSemana: number[] = [11, 3, 4, 4, 3, 2, 2, 1];
    wizardModoCreacionAnual: 'manual' | 'automatica' = 'manual';
    wizardPreviewGenerando = false;
    wizardPreviewAprobada = false;
    wizardPreviewDesactualizada = false;
    wizardPreviewResumen: {
        alcance: string;
        operadores: number;
        meses: number;
        turnosBasePlanificados: number;
        turnosAutocompletados: number;
        diasConCoberturaObjetivo: number;
        totalDias: number;
        diasConFranjasSinCobertura: number;
        diasConCoberturaInsuficiente: number;
        ajustesModulosMinimos: number;
        minimoOperadoresPorModulo: number;
        distribucionModulos: Array<{
            modulo: CalendarModule;
            minimo: number;
            maximo: number;
            promedio: number;
        }>;
        advertencias: string[];
    } | null = null;


    pasoActualCreacion = 1;
    operadoresSeleccionadosCreacion: Record<number, boolean> = {};
    claseTurnoPorOperador: Record<number, ShiftClass> = {};
    turnosAsignadosTemporales: Record<string, number | null> = {}; // key: agenteId-mes-dia

    wizardMesVista = 1;
    wizardDiasSeleccionados42 = new Set<number>();
    wizardDiasSeleccionados52 = new Set<number>();
    wizardTurnoAsignar42: number | null = null;
    wizardTurnoAsignar52: number | null = null;
    notificacionesProximoVencimiento: Array<{
        agente: Agente;
        modulo: string;
        fechaFin: string;
        diasRestantes: number;
    }> = [];

    modalDia = {
        agenteId: null as number | null,
        agenteNombre: '',
        anio: 0,
        mes: 0,
        dia: 0,
        turnoId: null as number | null,
        horaInicio: '',
        horaFin: '',
        solicitarCambioTurno: false,
        tipoCambioTurno: 'operador' as 'operador' | 'empresa',
        agenteCambioId: null as number | null,
        modoAsignacionExtra: 'modulo' as 'modulo' | 'sobretiempo',
        claseSobretiempo: '50' as '100' | '50' | '25',
        moduloEdicion: DEFAULT_CALENDAR_MODULE as CalendarModule,
    };
    mostrandoModalSobretiempoRapido = false;
    guardandoModalSobretiempoRapido = false;
    modalSobretiempoRapido = {
        agenteId: null as number | null,
        agenteNombre: '',
        anio: 0,
        mes: 0,
        dia: 0,
        turnoBaseId: null as number | null,
        claseSobretiempo: '100' as '100' | '50' | '25',
        horaInicio: '',
        horaFin: '',
    };
    objetivosSobretiempoRapido: Array<{ agenteId: number; dia: number; turnoBaseId: number }> = [];
    tipoCambioRapidoSeleccionado: 'operador' | 'empresa' = 'operador';
    guardandoCambioRapido = false;
    cambioRapidoPendiente: { solicitanteId: number; receptorId: number; dia: number; modulo: CalendarModule } | null = null;

    asignaciones: Record<string, number | null> = {};
    asignacionesObj: Record<string, any> = {};
    asignacionesDefault: Record<string, number | null> = {};
    asignacionesObjDefault: Record<string, any> = {};
    asignacionesVacaciones: Record<string, number | null> = {};
    private asignacionesPorModulo: Partial<Record<CalendarModule, Record<string, number | null>>> = {};
    private asignacionesObjPorModulo: Partial<Record<CalendarModule, Record<string, any>>> = {};
    private agentesConAsignacionPorModulo: Partial<Record<CalendarModule, Set<number>>> = {};
    reglasCalendario: AsignacionCalendario[] = [];
    reglasCalendarioTodos: AsignacionCalendario[] = [];
    franjas: FranjaHoraria[] = [];
    franjasLoading = true;
    private calendarAnimResetHandle: ReturnType<typeof setTimeout> | null = null;
    private monthDataLoadHandle: ReturnType<typeof setTimeout> | null = null;
    private visibleCellAnimationKeys = new Set<string>();
    private pendingCellAnimationKeys = new Set<string>();
    private cellAnimationResetHandle: ReturnType<typeof setTimeout> | null = null;
    private lastLoadedMonthKey = '';
    private resumenTurnosCacheKey = '';
    private resumenTurnosCacheData: {
        codigos: string[];
        porAgente: Record<number, Record<string, number>>;
        totalPorCodigo: Record<string, number>;
        totalDiasPorAgente: Record<number, number>;
        totalCambiosPorAgente: Record<number, number>;
        totalDiasMes: number;
        totalCambiosMes: number;
    } | null = null;
    private resumenTurnosDiarioCacheKey = '';
    private resumenTurnosDiarioCacheData: Record<number, Record<string, number>> | null = null;
    private agentesFiltradosCacheKey = '';
    private agentesFiltradosCacheData: Agente[] = [];
    private turnosActivosTipoAsignacionCacheKey = '';
    private turnosActivosTipoAsignacionCacheData: Array<{ turno: Turno; modulo: CalendarModule; key: string }> = [];
    private celdaLabelMemoCache = new Map<string, string>();
    private celdaBackgroundMemoCache = new Map<string, string>();
    private celdaTextColorMemoCache = new Map<string, string>();
    private celdaVaciaMemoCache = new Map<string, boolean>();
    private celdaSobretiempoMemoCache = new Map<string, boolean>();
    private routeParamSub?: Subscription;
    private refreshSub?: Subscription;
    private notificacionesIdleHandle: ReturnType<typeof setTimeout> | number | null = null;
    private cargaNoCriticaHandle: ReturnType<typeof setTimeout> | null = null;
    private catalogoTurnosCargando = false;
    private catalogoTurnosInicializado = false;
    private readonly advertenciaModuloPertenecienteStorageKey = 'asignacion.advertencia_modulo_perteneciente.ocultar';
    private ocultarAdvertenciaModuloPerteneciente = false;

    private static FERIADOS_EC: string[] = [
        '01-01',
        '05-01',
        '05-24',
        '08-10',
        '10-09',
        '11-02',
        '11-03',
        '12-25',
    ];

    constructor(
        private route: ActivatedRoute,
        private router: Router,
        private location: Location,
        private agentesService: AgentesService,
        private asignacionesService: AsignacionesService,
        private turnosService: TurnosService,
        private asignacionesCalendarioService: AsignacionesCalendarioService,
        private cambiosTurnoService: CambiosTurnoService,
        private calendarRefresh: CalendarRefreshService,
        private operatorOrderService: OperatorOrderService,
        private franjasHorariasService: FranjasHorariasService,
        private calendarioCompartirService: CalendarioCompartirService,
    ) { }

    ngOnInit(): void {
        this.daysInMonthCacheado = this.getDaysInMonth(this.selectedMonth);
        this.cargarPreferenciaAdvertenciaModuloPerteneciente();

        this.routeParamSub = this.route.paramMap.subscribe((params) => {
            const raw = (params.get('modulo') || DEFAULT_CALENDAR_MODULE).trim().toLowerCase() as CalendarModule;
            this.activeModule = CALENDAR_MODULE_KEYS.has(raw)
                ? raw
                : DEFAULT_CALENDAR_MODULE;
            if (this.activeModule !== DEFAULT_CALENDAR_MODULE) {
                this.modoDiaIncompletoActivo = false;
            }
            if (this.activeModule === 'vacaciones' && this.modoAsignacionMultiple !== 'simple') {
                this.modoAsignacionMultiple = 'simple';
                this.turnosRapidosSeleccionados = [];
            }
            if (this.activeModule !== DEFAULT_CALENDAR_MODULE) {
                this.moduloSeleccionRapidaTipoAsignacion = this.activeModule;
            }
            this.activeModuleLabel =
                this.calendarModules.find((item) => item.key === this.activeModule)?.label ||
                'Turnos';
            this.invalidateViewMemoCaches();
            if (!this.datosBaseInicializados) {
                this.cargarAgentes();
                this.cargarTurnos();
                this.programarCargaNoCriticaInicial();
                this.datosBaseInicializados = true;
            }
            this.precargarTurnosSeleccionRapida();
            this.cargarAsignaciones();
        });

        this.refreshSub = this.calendarRefresh.refresh$.pipe(auditTime(120)).subscribe(() => {
            this.cargarAsignaciones();
        });

        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            this.notificacionesIdleHandle = (window as any).requestIdleCallback(
                () => this.cargarNotificacionesVencimiento(),
                { timeout: 2000 },
            );
        } else {
            this.notificacionesIdleHandle = setTimeout(() => this.cargarNotificacionesVencimiento(), 1200);
        }
    }

    ngOnDestroy(): void {
        if (this.calendarAnimResetHandle) {
            clearTimeout(this.calendarAnimResetHandle);
            this.calendarAnimResetHandle = null;
        }
        if (this.monthDataLoadHandle) {
            clearTimeout(this.monthDataLoadHandle);
            this.monthDataLoadHandle = null;
        }
        if (this.cellAnimationResetHandle) {
            clearTimeout(this.cellAnimationResetHandle);
            this.cellAnimationResetHandle = null;
        }
        this.routeParamSub?.unsubscribe();
        this.refreshSub?.unsubscribe();
        if (this.notificacionesIdleHandle != null) {
            if (typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
                (window as any).cancelIdleCallback(this.notificacionesIdleHandle);
            } else {
                clearTimeout(this.notificacionesIdleHandle);
            }
            this.notificacionesIdleHandle = null;
        }
        if (this.cargaNoCriticaHandle) {
            clearTimeout(this.cargaNoCriticaHandle);
            this.cargaNoCriticaHandle = null;
        }
    }

    private programarCargaNoCriticaInicial(): void {
        if (this.cargaNoCriticaHandle) {
            clearTimeout(this.cargaNoCriticaHandle);
        }
        this.cargaNoCriticaHandle = setTimeout(() => {
            if (this.mostrarFranjasHorarias) {
                this.cargarFranjas();
            }
            this.cargarTurnosModuloWizard('supervisores');
            this.cargaNoCriticaHandle = null;
        }, 1400);
    }

    trackByAgente(index: number, agente: Agente): number {
        return agente.id;
    }

    trackByDia(index: number, dia: number): number {
        return dia;
    }

    trackByDay = this.trackByDia;

    private invalidateViewMemoCaches(): void {
        this.agentesFiltradosCacheKey = '';
        this.agentesFiltradosCacheData = [];
        this.turnosActivosTipoAsignacionCacheKey = '';
        this.turnosActivosTipoAsignacionCacheData = [];
        this.celdaLabelMemoCache.clear();
        this.celdaBackgroundMemoCache.clear();
        this.celdaTextColorMemoCache.clear();
        this.celdaVaciaMemoCache.clear();
        this.celdaSobretiempoMemoCache.clear();
        this.resumenTurnosCacheKey = '';
        this.resumenTurnosCacheData = null;
        this.resumenTurnosDiarioCacheKey = '';
        this.resumenTurnosDiarioCacheData = null;
    }

    private getCeldaMemoKey(agenteId: number, dia: number): string {
        return `${agenteId}-${dia}`;
    }

    getCeldaLabelMemo(agenteId: number, dia: number): string {
        const key = this.getCeldaMemoKey(agenteId, dia);
        if (this.celdaLabelMemoCache.has(key)) {
            return this.celdaLabelMemoCache.get(key) || '';
        }
        const value = this.getCeldaLabel(agenteId, dia);
        this.celdaLabelMemoCache.set(key, value);
        return value;
    }

    getCeldaBackgroundMemo(agenteId: number, dia: number): string {
        const key = this.getCeldaMemoKey(agenteId, dia);
        if (this.celdaBackgroundMemoCache.has(key)) {
            return this.celdaBackgroundMemoCache.get(key) || '#ffffff';
        }
        const value = this.getCeldaBackground(agenteId, dia);
        this.celdaBackgroundMemoCache.set(key, value);
        return value;
    }

    getCeldaTextColorMemo(agenteId: number, dia: number): string {
        const key = this.getCeldaMemoKey(agenteId, dia);
        if (this.celdaTextColorMemoCache.has(key)) {
            return this.celdaTextColorMemoCache.get(key) || '#0f172a';
        }
        const value = this.getContrastText(this.getCeldaBackgroundMemo(agenteId, dia));
        this.celdaTextColorMemoCache.set(key, value);
        return value;
    }

    esCeldaVaciaMemo(agenteId: number, dia: number): boolean {
        const key = this.getCeldaMemoKey(agenteId, dia);
        if (this.celdaVaciaMemoCache.has(key)) {
            return !!this.celdaVaciaMemoCache.get(key);
        }
        const value = this.esCeldaVacia(agenteId, dia);
        this.celdaVaciaMemoCache.set(key, value);
        return value;
    }

    tieneMarcaSobretiempoMemo(agenteId: number, dia: number): boolean {
        const key = this.getCeldaMemoKey(agenteId, dia);
        if (this.celdaSobretiempoMemoCache.has(key)) {
            return !!this.celdaSobretiempoMemoCache.get(key);
        }
        const value = this.tieneMarcaSobretiempo(agenteId, dia);
        this.celdaSobretiempoMemoCache.set(key, value);
        return value;
    }

    private precargarTurnosSeleccionRapida(): void {
        const modulos = this.getModulosDisponiblesSeleccionRapida();
        for (const modulo of modulos) {
            this.cargarTurnosModuloWizard(modulo);
        }
    }

    getMonthName(month: number): string {
        return MONTHS_ES[month - 1];
    }

    getAgentesFiltrados(): Agente[] {
        const filtroNombre = this.busquedaAgenteModulo.trim().toLowerCase();
        const cacheKey = [
            this.activeModule,
            this.filtroModuloAgentes || '',
            filtroNombre,
            this.agentes.length,
            this.codigosSecundariosVersion,
            this.reglasCalendarioLoadedAt,
        ].join('|');
        if (this.agentesFiltradosCacheKey === cacheKey) {
            return this.agentesFiltradosCacheData;
        }

        const filtrados = this.agentes.filter((agente) => {
            if (this.activeModule === 'supervisores' && !this.esSupervisorAgente(agente.id)) {
                return false;
            }
            if ((this.activeModule === 'sobretiempos' || this.activeModule === 'subsistencias') && this.esSupervisorAgente(agente.id)) {
                return false;
            }
            if (this.filtroModuloAgentes && !this.agentePerteneceAModuloFiltrado(agente, this.filtroModuloAgentes)) {
                return false;
            }
            if (!filtroNombre) {
                return true;
            }
            const nombreCompleto = `${agente.nombre || ''} ${agente.apellido || ''}`.trim().toLowerCase();
            const legajo = String(agente.legajo || '').toLowerCase();
            return nombreCompleto.includes(filtroNombre) || legajo.includes(filtroNombre);
        });
        this.agentesFiltradosCacheKey = cacheKey;
        this.agentesFiltradosCacheData = filtrados;
        return filtrados;
    }

    private agentePerteneceAModuloFiltrado(agente: Agente, modulo: CalendarModule): boolean {
        if (modulo === 'supervisores') {
            return this.esSupervisorAgente(agente.id);
        }
        const setModulo = this.agentesConAsignacionPorModulo[modulo];
        if (!setModulo) {
            return false;
        }
        return setModulo.has(agente.id);
    }

    private getModuloResumenActivo(): CalendarModule {
        return this.filtroModuloAgentes || this.activeModule;
    }

    onFiltrosAgentesChange(): void {
        this.invalidateViewMemoCaches();
        if (this.modoZoom) {
            this.zoomScale = this.clampZoomScale(this.zoomScale);
        }
    }

    irVistaAnual(): void {
        this.router.navigate(['/asignacion', 'anual'], {
            queryParams: {
                anio: this.selectedYear,
                from: this.activeModule,
            },
        });
    }

    private tieneContenidoAsignacionModulo(modulo: CalendarModule, asig: any): boolean {
        if (!asig) {
            return false;
        }
        if (modulo === 'sobretiempos') {
            const h100 = Number(asig.horas_100 || 0);
            const h50 = Number(asig.horas_50 || 0);
            const h25 = Number(asig.horas_25 || 0);
            const tieneHoras = h100 > 0 || h50 > 0 || h25 > 0;
            return tieneHoras || !!asig.hora_inicio || !!asig.hora_fin || Number(asig.turno_id || 0) > 0;
        }
        if (modulo === 'subsistencias') {
            return Number(asig.subsistencia_turno_cumplido || 0) > 0 || !!asig.subsistencia_invalida;
        }
        return Number(asig.turno_id || 0) > 0;
    }

    abrirModalCorreoCalendario(): void {
        this.correoAsunto = `Calendario ${this.getMonthName(this.selectedMonth)} ${this.selectedYear} - ${this.activeModuleLabel}`;
        this.correoModalError = '';
        this.mostrandoModalCorreoCalendario = true;
        this.cargarDestinatariosSugeridos();
    }

    cerrarModalCorreoCalendario(): void {
        this.mostrandoModalCorreoCalendario = false;
        this.correoModalError = '';
    }

    async enviarCorreoCalendario(): Promise<void> {
        const destinatarios = this.destinatariosCorreoValidos;
        if (!destinatarios.length) {
            this.correoModalError = 'Agregue al menos un destinatario válido.';
            return;
        }
        if (this.destinatariosCorreoInvalidos.length > 0) {
            this.correoModalError = 'Revise los correos inválidos antes de enviar.';
            return;
        }
        if (!this.correoAsunto.trim()) {
            this.correoModalError = 'El asunto es obligatorio.';
            return;
        }

        this.correoModalError = '';
        this.enviandoCorreoCalendario = true;
        try {
            const imageBase64 = this.generarImagenCalendarioBase64();
            await firstValueFrom(
                this.calendarioCompartirService.enviarCalendario({
                    destinatarios,
                    asunto: this.correoAsunto || 'Calendario de turnos',
                    imagen_base64: imageBase64,
                    nombre_archivo: `calendario-${this.selectedYear}-${String(this.selectedMonth).padStart(2, '0')}.png`,
                    modulo_calendario: this.activeModule,
                }),
            );
            this.cerrarModalCorreoCalendario();
            alert('Calendario enviado por correo como imagen PNG.');
        } catch (error) {
            console.error(error);
            const detalle = error instanceof HttpErrorResponse
                ? (error.error?.detail || error.message || 'Error de servidor')
                : 'Error desconocido';
            this.correoModalError = `No se pudo enviar el calendario: ${detalle}`;
        } finally {
            this.enviandoCorreoCalendario = false;
        }
    }

    private async cargarDestinatariosSugeridos(): Promise<void> {
        this.cargandoDestinatariosCorreo = true;
        try {
            const lista = await firstValueFrom(this.calendarioCompartirService.listarDestinatarios(true));
            this.destinatariosSugeridosCorreo = (lista || []).map((item) => item.email).filter(Boolean);
        } catch {
            this.destinatariosSugeridosCorreo = [];
        } finally {
            this.cargandoDestinatariosCorreo = false;
        }
    }

    agregarDestinatarioSugerido(email: string): void {
        const normalized = (email || '').trim();
        if (!normalized) {
            return;
        }
        const actuales = this.correoDestinatarios
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0);
        if (actuales.includes(normalized)) {
            return;
        }
        actuales.push(normalized);
        this.correoDestinatarios = actuales.join(', ');
        this.correoModalError = '';
    }

    async guardarNuevoDestinatarioCorreo(): Promise<void> {
        const email = this.nuevoDestinatarioCorreo.trim();
        if (!email) {
            this.correoModalError = 'Ingrese un correo para guardarlo.';
            return;
        }
        if (!this.correoRegex.test(email)) {
            this.correoModalError = 'El correo nuevo no tiene un formato válido.';
            return;
        }
        try {
            const creado = await firstValueFrom(
                this.calendarioCompartirService.crearDestinatario({ email, activo: true }),
            );
            this.nuevoDestinatarioCorreo = '';
            this.destinatariosSugeridosCorreo = [...this.destinatariosSugeridosCorreo, creado.email]
                .filter((value, index, arr) => arr.indexOf(value) === index)
                .sort((a, b) => a.localeCompare(b));
            this.agregarDestinatarioSugerido(creado.email);
            this.correoModalError = '';
        } catch (error) {
            const detalle = error instanceof HttpErrorResponse
                ? (error.error?.detail || error.message || 'Error de servidor')
                : 'Error desconocido';
            this.correoModalError = `No se pudo guardar el correo: ${detalle}`;
        }
    }

    get destinatariosCorreoLista(): string[] {
        return this.correoDestinatarios
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0);
    }

    get destinatariosCorreoValidos(): string[] {
        const vistos = new Set<string>();
        return this.destinatariosCorreoLista
            .map((item) => item.toLowerCase())
            .filter((item) => {
                if (!this.correoRegex.test(item) || vistos.has(item)) {
                    return false;
                }
                vistos.add(item);
                return true;
            });
    }

    get destinatariosCorreoInvalidos(): string[] {
        return this.destinatariosCorreoLista.filter((item) => !this.correoRegex.test(item));
    }

    get puedeEnviarCorreoCalendario(): boolean {
        return !this.enviandoCorreoCalendario
            && this.destinatariosCorreoValidos.length > 0
            && this.destinatariosCorreoInvalidos.length === 0
            && !!this.correoAsunto.trim();
    }

    quitarDestinatario(email: string): void {
        const objetivo = (email || '').trim().toLowerCase();
        const restantes = this.destinatariosCorreoLista.filter((item) => item.toLowerCase() !== objetivo);
        this.correoDestinatarios = restantes.join(', ');
    }

    private generarImagenCalendarioBase64(): string {
        const dias = this.daysInMonthCacheado.length ? this.daysInMonthCacheado : this.getDaysInMonth(this.selectedMonth);
        const operadores = this.agentes || [];
        const operadorColWidth = 220;
        const diaColWidth = 44;
        const headerHeight = 56;
        const rowHeight = 34;
        const footerHeight = 34;
        const width = operadorColWidth + dias.length * diaColWidth;
        const height = headerHeight + operadores.length * rowHeight + footerHeight;
        const scale = 2;

        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('No se pudo crear contexto de canvas');
        }
        ctx.scale(scale, scale);

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);

        ctx.font = '700 14px Segoe UI';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(`Calendario ${this.getMonthName(this.selectedMonth)} ${this.selectedYear} - ${this.activeModuleLabel}`, 10, 18);

        // Header
        ctx.fillStyle = '#dbe5f5';
        ctx.fillRect(0, 22, operadorColWidth, headerHeight - 22);
        ctx.fillStyle = '#0f172a';
        ctx.font = '600 12px Segoe UI';
        ctx.fillText('Operador', 8, 46);

        for (let i = 0; i < dias.length; i++) {
            const x = operadorColWidth + i * diaColWidth;
            ctx.fillStyle = '#e7eef9';
            ctx.fillRect(x, 22, diaColWidth, headerHeight - 22);
            ctx.fillStyle = '#0f172a';
            ctx.fillText(String(dias[i]), x + 14, 46);
        }

        // Body
        for (let r = 0; r < operadores.length; r++) {
            const y = headerHeight + r * rowHeight;
            const agente = operadores[r];
            const nombre = `${agente.nombre || ''} ${agente.apellido || ''}`.trim();

            ctx.fillStyle = r % 2 === 0 ? '#f8fafc' : '#f1f5f9';
            ctx.fillRect(0, y, operadorColWidth, rowHeight);
            ctx.fillStyle = '#1f2937';
            ctx.font = '600 11px Segoe UI';
            ctx.fillText(nombre.slice(0, 28), 8, y + 22);

            for (let c = 0; c < dias.length; c++) {
                const dia = dias[c];
                const x = operadorColWidth + c * diaColWidth;
                const label = this.getCeldaLabel(agente.id, dia) || '—';
                const bg = this.getCeldaBackground(agente.id, dia) || '#e2e8f0';
                const textColor = this.getContrastText(bg);

                ctx.fillStyle = '#eef2f7';
                ctx.fillRect(x, y, diaColWidth, rowHeight);
                ctx.fillStyle = bg;
                ctx.fillRect(x + 4, y + 6, diaColWidth - 8, rowHeight - 12);
                ctx.fillStyle = textColor;
                ctx.font = '700 10px Segoe UI';
                ctx.fillText(label.slice(0, 4), x + 8, y + 21);
            }
        }

        // Footer
        const footerY = headerHeight + operadores.length * rowHeight;
        ctx.fillStyle = '#dbe5f5';
        ctx.fillRect(0, footerY, width, footerHeight);
        ctx.fillStyle = '#0f172a';
        ctx.font = '600 11px Segoe UI';
        ctx.fillText('Operadores / día', 8, footerY + 21);
        for (let c = 0; c < dias.length; c++) {
            const x = operadorColWidth + c * diaColWidth;
            const count = this.getOperadoresPorDia(dias[c]);
            ctx.fillText(String(count || 0), x + 16, footerY + 21);
        }

        // Grid
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        for (let y = 22; y <= height; y += rowHeight) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
        }
        for (let x = 0; x <= width; x += diaColWidth) {
            const gx = x === 0 ? 0 : operadorColWidth + (x - diaColWidth);
            if (gx < 0 || gx > width) continue;
            ctx.beginPath();
            ctx.moveTo(gx, 22);
            ctx.lineTo(gx, height);
            ctx.stroke();
        }

        return canvas.toDataURL('image/png');
    }

    getDaysInMonth(month: number): number[] {
        const key = `${this.selectedYear}-${month}`;
        const cached = this.daysInMonthByYearMonthCache[key];
        if (cached) {
            return cached;
        }
        const days = new Date(this.selectedYear, month, 0).getDate();
        const generated = Array.from({ length: days }, (_, i) => i + 1);
        this.daysInMonthByYearMonthCache[key] = generated;
        return generated;
    }

    private actualizarDaysCache(): void {
        this.daysInMonthCacheado = this.getDaysInMonth(this.selectedMonth);
        this.actualizarCoberturaFranjasCache();
    }

    get mostrarFranjasHorarias(): boolean {
        return this.activeModule === DEFAULT_CALENDAR_MODULE;
    }

    private actualizarCoberturaFranjasCache(): void {
        if (!this.mostrarFranjasHorarias) {
            this.coberturaFranjasCacheado = [];
            return;
        }
        const dias = this.daysInMonthCacheado;
        this.coberturaFranjasCacheado = this.franjas.map((franja) => ({
            franja,
            counts: dias.map((day) =>
                this.agentes.filter((agente) => {
                    // Los supervisores no forman parte del conteo de franjas horarias.
                    if (this.esSupervisorAgente(agente.id)) {
                        return false;
                    }
                    const key = `${agente.id}-${this.selectedYear}-${this.selectedMonth}-${day}`;
                    const tieneTurnoVacaciones = this.asignacionesVacaciones[key] != null && this.asignacionesVacaciones[key] !== 0;
                    if (
                        tieneTurnoVacaciones ||
                        this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, day)
                    ) {
                        return false;
                    }
                    const turno = this.resolverTurnoParaCoberturaFranja(agente.id, day);
                    if (!turno?.hora_inicio || !turno?.hora_fin) return false;
                    return this.turnoSolapaFranja(
                        turno.hora_inicio, turno.hora_fin,
                        franja.hora_inicio, franja.hora_fin,
                    );
                }).length,
            ),
        }));
    }

    getCoberturaFranjas(): Array<{ franja: FranjaHoraria; counts: number[] }> {
        return this.coberturaFranjasCacheado;
    }

    getWeekdayShort(day: number): string {
        const date = new Date(this.selectedYear, this.selectedMonth - 1, day);
        return WEEKDAY_SHORT_ES[date.getDay()];
    }

    getWeekdayShortForMonth(month: number, day: number): string {
        const date = new Date(this.selectedYear, month - 1, day);
        return WEEKDAY_SHORT_ES[date.getDay()];
    }

    private deduplicarIniciales(value: string): string {
        return deduplicateInitials(value);
    }

    private getTurnosFuenteParaInicialFranja(): Turno[] {
        const turnosDefault = this.getTurnosPorModulo(DEFAULT_CALENDAR_MODULE);
        if (turnosDefault.length) {
            return turnosDefault;
        }
        const fromCatalogo = Object.values(this.turnosPorId)
            .filter((turno) => (turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) === DEFAULT_CALENDAR_MODULE);
        if (fromCatalogo.length) {
            return fromCatalogo;
        }
        return this.turnos
            .filter((turno) => (turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) === DEFAULT_CALENDAR_MODULE);
    }

    private getTurnoTurnosPorInicialFranja(inicial: string): Turno | null {
        const inicialObjetivo = String(inicial || '').trim().toUpperCase().charAt(0);
        if (!inicialObjetivo) {
            return null;
        }
        const candidatos = this.getTurnosFuenteParaInicialFranja();
        for (const turno of candidatos) {
            const codigoTurno = this.getTurnoCodigo(turno.id, DEFAULT_CALENDAR_MODULE)
                || this.getTurnoCodigo(turno.id)
                || turno.codigo
                || '';
            const inicialesTurno = this.deduplicarIniciales(String(codigoTurno).trim().toUpperCase());
            if (inicialesTurno.includes(inicialObjetivo)) {
                return turno;
            }
        }
        return null;
    }

    private resolverTurnoParaCoberturaFranja(agenteId: number, dia: number): Turno | null {
        const turnoBaseId = this.getTurnoIdPorModulo(
            agenteId,
            this.selectedYear,
            this.selectedMonth,
            dia,
            DEFAULT_CALENDAR_MODULE,
        );
        if (turnoBaseId) {
            const turnoBase = this.getTurnoPorModuloId(turnoBaseId, DEFAULT_CALENDAR_MODULE)
                || this.turnosPorId[turnoBaseId]
                || null;
            if (turnoBase?.hora_inicio && turnoBase?.hora_fin) {
                return turnoBase;
            }
        }

        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        const secundarios = this.asignacionesModulosSecundariosPorDia[key] || [];
        for (const item of secundarios) {
            if (item.modulo === 'vacaciones' || item.modulo === 'sobretiempos' || item.modulo === 'subsistencias') {
                continue;
            }
            const codigoSecundario = this.getTurnoCodigo(item.turnoId, item.modulo)
                || this.getTurnoCodigo(item.turnoId)
                || '';
            const inicialesSecundario = this.deduplicarIniciales(String(codigoSecundario).trim().toUpperCase());
            for (const inicial of inicialesSecundario.split('')) {
                const turnoMapeado = this.getTurnoTurnosPorInicialFranja(inicial);
                if (turnoMapeado?.hora_inicio && turnoMapeado?.hora_fin) {
                    return turnoMapeado;
                }
            }
        }

        return null;
    }

    private getTurnoIdParaConteoYResumen(agenteId: number, dia: number, modulo: CalendarModule): number | null {
        if (modulo !== DEFAULT_CALENDAR_MODULE) {
            return this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                modulo,
            );
        }
        const turnoBaseId = this.getTurnoIdPorModulo(
            agenteId,
            this.selectedYear,
            this.selectedMonth,
            dia,
            DEFAULT_CALENDAR_MODULE,
        );
        if (turnoBaseId) {
            return turnoBaseId;
        }
        const turnoMapeado = this.resolverTurnoParaCoberturaFranja(agenteId, dia);
        return turnoMapeado?.id ?? null;
    }

    private getModulosDiaIncompletoOrdenados(): CalendarModule[] {
        const prioridad: CalendarModule[] = [
            DEFAULT_CALENDAR_MODULE,
            'supervisores',
            'bitacora',
            'reclamos_en_linea',
            'servicios_en_linea',
        ];
        const extras = this.calendarModules
            .map((m) => m.key)
            .filter(
                (modulo) =>
                    modulo !== 'vacaciones'
                    && modulo !== 'sobretiempos'
                    && modulo !== 'subsistencias'
                    && !prioridad.includes(modulo),
            );
        return [...prioridad, ...extras];
    }

    private getAsignacionTurnoDiaIncompleto(
        agenteId: number,
        dia: number,
    ): { modulo: CalendarModule; turnoId: number; turno: Turno | null } | null {
        let primeraCoincidencia: { modulo: CalendarModule; turnoId: number; turno: Turno | null } | null = null;
        for (const modulo of this.getModulosDiaIncompletoOrdenados()) {
            const turnoId = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                modulo,
            );
            if (!turnoId) {
                continue;
            }
            const turno = this.getTurnoPorModuloId(turnoId, modulo) || this.turnosPorId[turnoId] || null;
            const data = { modulo, turnoId, turno };
            if (!primeraCoincidencia) {
                primeraCoincidencia = data;
            }
            if (turno?.hora_inicio && turno?.hora_fin) {
                return data;
            }
        }
        return primeraCoincidencia;
    }

    private getModuloSubsistenciaInvalidaDia(agenteId: number, dia: number): CalendarModule | null {
        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        for (const modulo of this.getModulosDiaIncompletoOrdenados()) {
            const registro = modulo === DEFAULT_CALENDAR_MODULE
                ? (
                    this.asignacionesObjPorModulo[DEFAULT_CALENDAR_MODULE]?.[key]
                    ?? this.asignacionesObjDefault[key]
                    ?? this.asignacionesObj[key]
                    ?? null
                )
                : (this.asignacionesObjPorModulo[modulo]?.[key] ?? null);
            if (registro?.subsistencia_invalida) {
                return modulo;
            }
        }
        return null;
    }

    getCodigoTurnoVisual(codigo: string | null | undefined): string {
        return normalizeTurnoCode(codigo);
    }

    getTurnoChipTooltip(turno: Turno): string {
        const codigo = this.getCodigoTurnoVisual(turno?.codigo) || '—';
        const inicio = this.extraerHoraCorta(turno?.hora_inicio) || '--:--';
        const fin = this.extraerHoraCorta(turno?.hora_fin) || '--:--';
        return `${codigo} · ${inicio} - ${fin}`;
    }

    getTurnoConHorarioLabel(turno: Turno): string {
        const codigo = this.getCodigoTurnoVisual(turno?.codigo) || '—';
        return `${codigo} · ${this.getTurnoHorarioLabelWizard(turno)}`;
    }

    cargarAgentes(): void {
        this.agentesService.getAll().subscribe((data) => {
            const ordenados = this.operatorOrderService.sortAgentes(data);
            this.agentesActivosPorId = {};
            for (const agente of ordenados) {
                this.agentesActivosPorId[agente.id] = !!agente.activo;
            }
            this.agentes = ordenados;
            this.invalidateViewMemoCaches();
            this.actualizarCoberturaFranjasCache();
        });
    }

    esAgenteActivo(agenteId: number): boolean {
        return this.agentesActivosPorId[agenteId] !== false;
    }

    esSupervisorAgente(agenteId: number): boolean {
        const agente = this.agentes.find((a) => a.id === agenteId);
        const habilitados = (agente?.calendarios_habilitados || [])
            .map((item: any) => String(item || '').trim().toLowerCase());
        return habilitados.includes('supervisores');
    }

    esVistaSupervisorOperador(agenteId: number): boolean {
        return this.activeModule === 'supervisores' && this.esSupervisorAgente(agenteId);
    }

    cargarTurnos(): void {
        this.turnosService.getAll().subscribe((data) => {
            this.turnos = data;
            this.invalidateViewMemoCaches();

        });
    }

    cargarTurnosCatalogo(): void {
        if (this.catalogoTurnosInicializado || this.catalogoTurnosCargando) {
            return;
        }
        this.catalogoTurnosCargando = true;
        const requests = this.calendarModules.map((module) =>
            this.turnosService.getAll(module.key).pipe(catchError(() => of([] as Turno[]))),
        );
        forkJoin(requests).subscribe({
            next: (resultado) => {
                const catalogo: Record<number, Turno> = {};
                const porModulo: Partial<Record<CalendarModule, Turno[]>> = {};
                for (let i = 0; i < resultado.length; i++) {
                    const lista = resultado[i] || [];
                    const modulo = this.calendarModules[i]?.key;
                    if (modulo) {
                        porModulo[modulo] = lista.map((turno) => ({
                            ...turno,
                            modulo_calendario: modulo,
                        }));
                    }
                    for (const turno of lista) {
                        catalogo[turno.id] = turno;
                    }
                }
                this.turnosPorId = catalogo;
                this.turnosPorModulo = porModulo;
                this.catalogoTurnosInicializado = true;
                this.catalogoTurnosCargando = false;
                this.invalidateViewMemoCaches();
            },
            error: () => {
                this.turnosPorId = {};
                this.turnosPorModulo = {};
                this.catalogoTurnosInicializado = false;
                this.catalogoTurnosCargando = false;
                this.invalidateViewMemoCaches();
            },
        });
    }

    cargarAsignaciones(): void {
        if (!this.selectedYear || !this.selectedMonth) return;

        const monthKey = `${this.selectedYear}-${this.selectedMonth}`;
        const monthChanged = this.lastLoadedMonthKey !== monthKey;

        this.asignaciones = {};
        this.asignacionesObj = {};
        this.asignacionesDefault = {};
        this.asignacionesObjDefault = {};
        this.asignacionesVacaciones = {};
        this.asignacionesPorModulo = {};
        this.asignacionesObjPorModulo = {};
        this.asignacionesService.getMensualConsolidado(this.selectedYear, this.selectedMonth).subscribe({
            next: (consolidado) => {
                const horasPorModulo = consolidado.horas_por_modulo || {};
                const activas = (horasPorModulo[this.activeModule] || []) as any[];
                const base = (horasPorModulo[DEFAULT_CALENDAR_MODULE] || []) as any[];
                const vacaciones = (horasPorModulo.vacaciones || []) as any[];

                const preloadedByModule: Partial<Record<CalendarModule, any[]>> = {};
                const porModulo: Partial<Record<CalendarModule, Record<string, number | null>>> = {};
                const objPorModulo: Partial<Record<CalendarModule, Record<string, any>>> = {};
                const agentesPorModulo: Partial<Record<CalendarModule, Set<number>>> = {};
                for (const modulo of this.calendarModules.map((m) => m.key)) {
                    const lista = (horasPorModulo[modulo] || []) as any[];
                    preloadedByModule[modulo] = lista;
                    const mapaModulo: Record<string, number | null> = {};
                    const mapaObjModulo: Record<string, any> = {};
                    const agentesSet = new Set<number>();
                    for (const asig of lista) {
                        const key = `${asig.agente_id}-${asig.anio}-${asig.mes}-${asig.dia}`;
                        mapaModulo[key] = asig.turno_id ?? null;
                        mapaObjModulo[key] = asig;
                        const agenteId = Number(asig?.agente_id);
                        if (Number.isFinite(agenteId) && agenteId > 0 && this.tieneContenidoAsignacionModulo(modulo, asig)) {
                            agentesSet.add(agenteId);
                        }
                    }
                    porModulo[modulo] = mapaModulo;
                    objPorModulo[modulo] = mapaObjModulo;
                    agentesPorModulo[modulo] = agentesSet;
                }
                this.asignacionesPorModulo = porModulo;
                this.asignacionesObjPorModulo = objPorModulo;
                this.agentesConAsignacionPorModulo = agentesPorModulo;

                activas.forEach((asig) => {
                    const key = `${asig.agente_id}-${asig.anio}-${asig.mes}-${asig.dia}`;
                    this.asignaciones[key] = asig.turno_id ?? null;
                    this.asignacionesObj[key] = asig;
                });
                base.forEach((asig) => {
                    const key = `${asig.agente_id}-${asig.anio}-${asig.mes}-${asig.dia}`;
                    this.asignacionesDefault[key] = asig.turno_id ?? null;
                    this.asignacionesObjDefault[key] = asig;
                });
                const fuenteVacaciones = this.activeModule === 'vacaciones' ? activas : vacaciones;
                fuenteVacaciones.forEach((asig) => {
                    const key = `${asig.agente_id}-${asig.anio}-${asig.mes}-${asig.dia}`;
                    this.asignacionesVacaciones[key] = asig.turno_id ?? null;
                });

                this.reglasCalendarioTodos = (consolidado.reglas_activas || []) as AsignacionCalendario[];
                this.reglasCalendario = this.reglasCalendarioTodos.filter(
                    (r) => r.modulo_calendario === this.activeModule,
                );
                this.reglasCalendarioLoadedAt = Date.now();
                this.invalidateViewMemoCaches();

                this.actualizarCoberturaFranjasCache();
                setTimeout(() => this.detectarCalendarioVacio(), 500);
                this.cargarMarcadoresSobretiempo(preloadedByModule);
                this.cargarCodigosModulosSecundarios(preloadedByModule);
                this.aplicarAnimacionPostCarga(monthChanged);
                this.lastLoadedMonthKey = monthKey;
            },
            error: () => {
                this.asignaciones = {};
                this.asignacionesObj = {};
                this.asignacionesDefault = {};
                this.asignacionesObjDefault = {};
                this.asignacionesVacaciones = {};
                this.asignacionesPorModulo = {};
                this.asignacionesObjPorModulo = {};
                this.agentesConAsignacionPorModulo = {};
                this.sobretiempoMarcadores = {};
                this.sobretiempoRegistrosPorDia = {};
                this.codigosModulosSecundariosPorDia = {};
                this.asignacionesModulosSecundariosPorDia = {};
                this.codigosSecundariosVersion += 1;
                this.cargarReglasCalendario();
                this.invalidateViewMemoCaches();
                this.visibleCellAnimationKeys.clear();
                this.pendingCellAnimationKeys.clear();
            },
        });
    }

    private aplicarAnimacionPostCarga(monthChanged: boolean): void {
        if (this.cellAnimationResetHandle) {
            clearTimeout(this.cellAnimationResetHandle);
            this.cellAnimationResetHandle = null;
        }

        let keys: string[] = [];
        if (monthChanged) {
            keys = Object.keys(this.asignaciones).filter((key) => this.asignaciones[key] != null);
        } else {
            keys = Array.from(this.pendingCellAnimationKeys).filter((key) => this.asignaciones[key] != null);
        }

        this.visibleCellAnimationKeys = new Set(keys);
        this.pendingCellAnimationKeys.clear();
        if (!this.visibleCellAnimationKeys.size) {
            return;
        }

        this.cellAnimationResetHandle = setTimeout(() => {
            this.visibleCellAnimationKeys.clear();
            this.cellAnimationResetHandle = null;
        }, 380);
    }

    private registrarAnimacionPendiente(keys: string[], anio: number, mes: number): void {
        if (anio !== this.selectedYear || mes !== this.selectedMonth) {
            return;
        }
        for (const key of keys) {
            this.pendingCellAnimationKeys.add(key);
        }
    }

    debeAnimarCelda(agenteId: number, dia: number): boolean {
        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        return this.visibleCellAnimationKeys.has(key);
    }

    private cargarMarcadoresSobretiempo(preloadedByModule?: Partial<Record<CalendarModule, any[]>>): void {
        const preloaded = preloadedByModule?.sobretiempos;
        if (preloaded) {
            this.aplicarMarcadoresSobretiempo(preloaded);
            return;
        }
        this.asignacionesService.getAsignaciones(this.selectedYear, this.selectedMonth, 'sobretiempos').subscribe({
            next: (data) => this.aplicarMarcadoresSobretiempo(data as any[]),
            error: () => {
                this.sobretiempoMarcadores = {};
                this.sobretiempoRegistrosPorDia = {};
            },
        });
    }

    private aplicarMarcadoresSobretiempo(data: any[]): void {
        const markers: Record<string, string> = {};
        const registros: Record<string, any> = {};
        for (const item of data as any[]) {
            const key = `${item.agente_id}-${item.anio}-${item.mes}-${item.dia}`;
            registros[key] = item;
            const nocturnas = Number(item.horas_25 || 0);
            const extras = Number(item.horas_100 || 0);
            const suplementarias = Number(item.horas_50 || 0);
            if (nocturnas > 0) markers[key] = '#';
            else if (extras > 0) markers[key] = '++';
            else if (suplementarias > 0) markers[key] = '+';
        }
        this.sobretiempoMarcadores = markers;
        this.sobretiempoRegistrosPorDia = registros;
        this.invalidateViewMemoCaches();
    }

    private cargarCodigosModulosSecundarios(preloadedByModule?: Partial<Record<CalendarModule, any[]>>): void {
        const modulosVisibles = this.getModulosNoDefault().filter((m) => m.key !== 'sobretiempos' && m.key !== 'subsistencias');
        if (!modulosVisibles.length) {
            this.codigosModulosSecundariosPorDia = {};
            this.asignacionesModulosSecundariosPorDia = {};
            this.codigosSecundariosVersion += 1;
            this.actualizarCoberturaFranjasCache();
            return;
        }
        const modulosFaltantes = modulosVisibles.filter((m) => !(preloadedByModule?.[m.key]));
        const requests = modulosFaltantes.map((m) =>
            this.asignacionesService.getAsignaciones(this.selectedYear, this.selectedMonth, m.key),
        );

        const applyData = (fetched: any[][]): void => {
            const dataByModulo: Partial<Record<CalendarModule, any[]>> = { ...(preloadedByModule || {}) };
            for (let i = 0; i < modulosFaltantes.length; i++) {
                dataByModulo[modulosFaltantes[i].key] = fetched[i] || [];
            }

            const map: Record<string, string[]> = {};
            const asignacionesPorDia: Record<string, Array<{ modulo: CalendarModule; turnoId: number }>> = {};
            for (const moduloItem of modulosVisibles) {
                const modulo = moduloItem.key;
                const lista = dataByModulo[modulo] || [];
                for (const item of lista as any[]) {
                    const key = `${item.agente_id}-${item.anio}-${item.mes}-${item.dia}`;
                    const turnoId = Number(item.turno_id || 0);
                    if (!turnoId) continue;
                    const codigo = this.getTurnoCodigo(turnoId, modulo) || '';
                    if (!codigo) continue;
                    if (!map[key]) map[key] = [];
                    if (!asignacionesPorDia[key]) asignacionesPorDia[key] = [];
                    const yaExiste = asignacionesPorDia[key].some((x) => x.modulo === modulo && x.turnoId === turnoId);
                    if (!yaExiste) {
                        map[key].push(codigo);
                        asignacionesPorDia[key].push({ modulo, turnoId });
                    }
                }
            }
            this.codigosModulosSecundariosPorDia = map;
            this.asignacionesModulosSecundariosPorDia = asignacionesPorDia;
            this.codigosSecundariosVersion += 1;
            this.invalidateViewMemoCaches();
            this.actualizarCoberturaFranjasCache();
        };

        if (!requests.length) {
            applyData([]);
            return;
        }

        forkJoin(requests).subscribe({
            next: (results) => applyData(results as any[][]),
            error: () => {
                this.codigosModulosSecundariosPorDia = {};
                this.asignacionesModulosSecundariosPorDia = {};
                this.codigosSecundariosVersion += 1;
                this.invalidateViewMemoCaches();
                this.actualizarCoberturaFranjasCache();
            },
        });
    }

    cargarReglasCalendario(): void {
        const requests = this.calendarModules.map((m) =>
            this.asignacionesCalendarioService.getActivas(m.key),
        );
        forkJoin(requests).subscribe({
            next: (results) => {
                this.reglasCalendarioTodos = results.reduce<AsignacionCalendario[]>(
                    (acc, current) => acc.concat(current || []),
                    [],
                );
                this.reglasCalendario = this.reglasCalendarioTodos.filter(
                    (r) => r.modulo_calendario === this.activeModule,
                );
                this.reglasCalendarioLoadedAt = Date.now();
            },
            error: () => {
                this.reglasCalendario = [];
                this.reglasCalendarioTodos = [];
                this.reglasCalendarioLoadedAt = 0;
            },
        });
    }

    cargarFranjas(): void {
        if (!this.mostrarFranjasHorarias) {
            this.franjasLoading = false;
            this.coberturaFranjasCacheado = [];
            return;
        }
        this.franjasLoading = true;
        this.franjasHorariasService.getAll(true).subscribe({
            next: (data) => {
                this.franjas = data.sort((a, b) => a.orden - b.orden);
                this.franjasLoading = false;
                this.invalidateViewMemoCaches();
                this.actualizarCoberturaFranjasCache();
            },
            error: () => {
                this.franjas = [];
                this.franjasLoading = false;
                this.invalidateViewMemoCaches();
            },
        });
    }

    private toMinutes(timeStr: string): number {
        const parts = timeStr.split(':').map(Number);
        return parts[0] * 60 + (parts[1] ?? 0);
    }

    private turnoSolapaFranja(
        turnoInicio: string, turnoFin: string,
        franjaInicio: string, franjaFin: string,
    ): boolean {
        const D = 1440; // minutes in a day
        const ti = this.toMinutes(turnoInicio);
        const tf = this.toMinutes(turnoFin);
        const fi = this.toMinutes(franjaInicio);
        const ff = this.toMinutes(franjaFin);

        // Expand overnight intervals into sub-intervals within [0, D)
        const tIntervals: [number, number][] = tf > ti ? [[ti, tf]] : [[ti, D], [0, tf]];
        const fIntervals: [number, number][] = ff > fi ? [[fi, ff]] : [[fi, D], [0, ff]];

        for (const [ta, tb] of tIntervals) {
            for (const [fa, fb] of fIntervals) {
                if (ta < fb && fa < tb) return true;
            }
        }
        return false;
    }

    getOperadoresPorDia(day: number): number {
        return this.getAgentesFiltrados().filter(
            (a) => {
                if (this.esSupervisorAgente(a.id)) {
                    return false;
                }
                const key = `${a.id}-${this.selectedYear}-${this.selectedMonth}-${day}`;
                const tieneTurnoVacaciones = this.asignacionesVacaciones[key] != null && this.asignacionesVacaciones[key] !== 0;
                if (tieneTurnoVacaciones || this.tieneVacacionesEnDia(a.id, this.selectedYear, this.selectedMonth, day)) {
                    return false;
                }
                return this.getTurnoIdParaConteoYResumen(a.id, day, DEFAULT_CALENDAR_MODULE) !== null;
            },
        ).length;
    }

    getCalendariosSecundarios(agenteId: number): string[] {
        const mes = String(this.selectedMonth).padStart(2, '0');
        const ultimoDia = new Date(this.selectedYear, this.selectedMonth, 0).getDate();
        const f0 = `${this.selectedYear}-${mes}-01`;
        const f1 = `${this.selectedYear}-${mes}-${String(ultimoDia).padStart(2, '0')}`;

        const modulos = this.reglasCalendarioTodos
            .filter(
                (r) =>
                    r.agente_id === agenteId &&
                    r.modulo_calendario !== this.activeModule &&
                    r.fecha_inicio <= f1 &&
                    r.fecha_fin >= f0,
            )
            .map((r) => r.modulo_calendario);

        const unicos = [...new Set(modulos)] as CalendarModule[];
        return unicos.map(
            (m) => this.calendarModules.find((cm) => cm.key === m)?.label ?? m,
        );
    }

    private getReglaActiva(agenteId: number, fecha: Date): AsignacionCalendario | null {
        const fechaISO = this.formatDateOnly(fecha);
        const candidatas = this.reglasCalendario
            .filter(
                (r) =>
                    r.agente_id === agenteId &&
                    r.modulo_calendario === this.activeModule &&
                    r.fecha_inicio <= fechaISO &&
                    r.fecha_fin >= fechaISO,
            )
            .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio));
        return candidatas[0] || null;
    }

    private getReglaActivaPorModulo(agenteId: number, fecha: Date, modulo: CalendarModule): AsignacionCalendario | null {
        const fechaISO = this.formatDateOnly(fecha);
        const candidatas = this.reglasCalendarioTodos
            .filter(
                (r) =>
                    r.agente_id === agenteId &&
                    r.modulo_calendario === modulo &&
                    r.activo &&
                    r.fecha_inicio <= fechaISO &&
                    r.fecha_fin >= fechaISO,
            )
            .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio));
        return candidatas[0] || null;
    }

    private tieneVacacionesActivas(agenteId: number, anio: number, mes: number, dia: number): boolean {
        const fecha = new Date(anio, mes - 1, dia);
        return !!this.getReglaActivaPorModulo(agenteId, fecha, 'vacaciones');
    }

    private tieneVacacionesEnDia(agenteId: number, anio: number, mes: number, dia: number): boolean {
        const key = `${agenteId}-${anio}-${mes}-${dia}`;
        const turnoVacaciones = this.asignacionesVacaciones[key];
        if (turnoVacaciones != null && turnoVacaciones !== 0) {
            return true;
        }
        return this.tieneVacacionesActivas(agenteId, anio, mes, dia);
    }

    private getKeySeleccionTurnos(agenteId: number, dia: number): string {
        return `${agenteId}-${dia}`;
    }

    private getObjetivosSeleccionados(agenteIdFallback: number, diaFallback: number): Array<{ agenteId: number; dia: number }> {
        if (!this.celdasSeleccionadasTurnos.size) {
            return [{ agenteId: agenteIdFallback, dia: diaFallback }];
        }
        const unicos = new Set<string>();
        const objetivos: Array<{ agenteId: number; dia: number }> = [];
        for (const key of this.celdasSeleccionadasTurnos) {
            const [agenteIdStr, diaStr] = key.split('-');
            const agenteId = Number(agenteIdStr);
            const dia = Number(diaStr);
            if (!Number.isFinite(agenteId) || !Number.isFinite(dia)) {
                continue;
            }
            const uniq = `${agenteId}-${dia}`;
            if (unicos.has(uniq)) {
                continue;
            }
            unicos.add(uniq);
            objetivos.push({ agenteId, dia });
        }
        return objetivos.length ? objetivos : [{ agenteId: agenteIdFallback, dia: diaFallback }];
    }

    private async bulkAsignarSinLimite(payload: any[]): Promise<any[]> {
        if (!payload.length) {
            return [];
        }
        const CHUNK_SIZE = 200;
        const results: any[] = [];
        for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
            const chunk = payload.slice(i, i + CHUNK_SIZE);
            const response = await firstValueFrom(this.asignacionesService.bulkAsignarTurnos(chunk));
            if (Array.isArray(response)) {
                results.push(...response);
            }
        }
        return results;
    }

    private getErroresBulk(response: any[]): any[] {
        if (!Array.isArray(response)) {
            return [];
        }
        return response.filter((item) => !!item?.error);
    }

    private getWarningsBulk(response: any[]): string[] {
        if (!Array.isArray(response)) {
            return [];
        }
        const unicos = new Set<string>();
        for (const item of response) {
            const warning = String(item?.warning || '').trim();
            if (warning) unicos.add(warning);
        }
        return Array.from(unicos);
    }

    private cargarPreferenciaAdvertenciaModuloPerteneciente(): void {
        if (typeof window === 'undefined') {
            this.ocultarAdvertenciaModuloPerteneciente = false;
            return;
        }
        this.ocultarAdvertenciaModuloPerteneciente =
            window.localStorage.getItem(this.advertenciaModuloPertenecienteStorageKey) === '1';
    }

    private guardarPreferenciaAdvertenciaModuloPerteneciente(ocultar: boolean): void {
        this.ocultarAdvertenciaModuloPerteneciente = ocultar;
        if (typeof window === 'undefined') {
            return;
        }
        if (ocultar) {
            window.localStorage.setItem(this.advertenciaModuloPertenecienteStorageKey, '1');
        } else {
            window.localStorage.removeItem(this.advertenciaModuloPertenecienteStorageKey);
        }
    }

    private mostrarAdvertenciasCoexistencia(warnings: string[]): void {
        if (!warnings.length || this.ocultarAdvertenciaModuloPerteneciente) return;
        const alcance = warnings.length > 1 ? 'en varias asignaciones' : 'en esta asignación';
        const noVolverAMostrar = confirm(
            `Aviso: la asignación se guardó ${alcance}.\n\n` +
            '¿Desea no volver a mostrar este aviso?\n' +
            'Aceptar = Sí | Cancelar = No',
        );
        if (noVolverAMostrar) {
            this.guardarPreferenciaAdvertenciaModuloPerteneciente(true);
        }
    }

    get esModuloSoloVisualizacion(): boolean {
        return this.activeModule === 'sobretiempos' || this.activeModule === 'subsistencias';
    }

    onClickCelda(agente: Agente, dia: number, event: MouseEvent): void {
        if (event.detail > 1) {
            return;
        }
        if (this.activeModule === 'subsistencias') {
            return;
        }
        if (this.activeModule === 'sobretiempos') {
            if (!agente.activo) {
                this.abrirModalOperadorInactivo(agente);
                return;
            }
            if (event.ctrlKey || event.shiftKey) {
                const key = this.getKeySeleccionTurnos(agente.id, dia);
                if (this.celdasSeleccionadasTurnos.has(key)) {
                    this.celdasSeleccionadasTurnos.delete(key);
                } else {
                    this.celdasSeleccionadasTurnos.add(key);
                }
                this.ultimaCeldaSeleccionManual = { agente, dia };
                this.esperandoAperturaModalSeleccion = true;
            }
            return;
        }
        if (this.activeModule === DEFAULT_CALENDAR_MODULE && (event.ctrlKey || event.shiftKey)) {
            const key = this.getKeySeleccionTurnos(agente.id, dia);
            if (this.celdasSeleccionadasTurnos.has(key)) {
                this.celdasSeleccionadasTurnos.delete(key);
            } else {
                this.celdasSeleccionadasTurnos.add(key);
            }
            this.ultimaCeldaSeleccionManual = { agente, dia };
            this.esperandoAperturaModalSeleccion = true;
            return;
        }
        if (this.esModuloSoloVisualizacion) {
            return;
        }
        if (this.modoDiaIncompletoActivo) {
            if (!agente.activo) {
                this.abrirModalOperadorInactivo(agente);
                return;
            }
            void this.toggleDiaIncompleto(agente, dia);
            return;
        }
        if (this.modoCambioTurnoActivo) {
            if (!agente.activo) {
                this.abrirModalOperadorInactivo(agente);
                return;
            }
            const key = this.getKeySeleccionTurnos(agente.id, dia);
            const objetivosActuales = Array.from(this.celdasSeleccionadasTurnos)
                .map((item) => {
                    const [agenteIdStr, diaStr] = item.split('-');
                    return { agenteId: Number(agenteIdStr), dia: Number(diaStr) };
                })
                .filter((obj) => Number.isFinite(obj.agenteId) && Number.isFinite(obj.dia));

            if (this.celdasSeleccionadasTurnos.has(key)) {
                this.celdasSeleccionadasTurnos.delete(key);
                return;
            }

            if (!objetivosActuales.length) {
                this.celdasSeleccionadasTurnos.add(key);
                return;
            }

            if (objetivosActuales.length === 1) {
                const primero = objetivosActuales[0];
                if (primero.dia !== dia) {
                    alert('Acción inválida');
                    return;
                }
                this.celdasSeleccionadasTurnos.add(key);
                void this.aplicarCambioTurnoDesdeSeleccion();
                return;
            }

            alert('Acción inválida');
            return;
        }
        if (
            this.turnosRapidosSeleccionados.length > 0 &&
            !this.modoCambioTurnoActivo &&
            !this.modoDiaIncompletoActivo &&
            !event.ctrlKey &&
            !event.shiftKey
        ) {
            if (!agente.activo) {
                this.abrirModalOperadorInactivo(agente);
                return;
            }
            void this.asignarTurnoRapidoDesdeBarra(agente.id, dia);
            return;
        }
        if (agente.activo && (event.ctrlKey || event.shiftKey)) {
            const key = this.getKeySeleccionTurnos(agente.id, dia);
            if (this.celdasSeleccionadasTurnos.has(key)) {
                this.celdasSeleccionadasTurnos.delete(key);
            } else {
                this.celdasSeleccionadasTurnos.add(key);
            }
            this.ultimaCeldaSeleccionManual = { agente, dia };
            this.esperandoAperturaModalSeleccion = true;
            return;
        }
        this.ultimaCeldaSeleccionManual = null;
        this.esperandoAperturaModalSeleccion = false;
        this.objetivosSeleccionSnapshot = [];
        this.celdasSeleccionadasTurnos.clear();
    }

    @HostListener('window:keyup', ['$event'])
    onKeyUpSeleccionManual(event: KeyboardEvent): void {
        const key = (event.key || '').toLowerCase();
        if (key === 'escape') {
            if (this.mostrandoModalTipoCambioRapido && !this.guardandoCambioRapido) {
                this.cerrarModalTipoCambioRapido();
                return;
            }
            if (this.mostrandoModalDiaIncompleto && !this.guardandoModalDiaIncompleto) {
                this.cerrarModalDiaIncompleto();
            }
            this.modoCambioTurnoActivo = false;
            this.modoDiaIncompletoActivo = false;
            this.cerrarIndicadores();
            this.celdasSeleccionadasTurnos.clear();
            this.ultimaCeldaSeleccionManual = null;
            this.esperandoAperturaModalSeleccion = false;
            this.objetivosSeleccionSnapshot = [];
            return;
        }
        if (key !== 'control' && key !== 'shift') {
            return;
        }
        if (this.activeModule === 'sobretiempos') {
            this.esperandoAperturaModalSeleccion = false;
            return;
        }
        if (this.activeModule === DEFAULT_CALENDAR_MODULE) {
            this.esperandoAperturaModalSeleccion = false;
            return;
        }
        if (this.mostrandoModalDia) {
            this.esperandoAperturaModalSeleccion = false;
            return;
        }
        this.esperandoAperturaModalSeleccion = false;
    }

    isCeldaSeleccionadaTurnos(agenteId: number, dia: number): boolean {
        return this.celdasSeleccionadasTurnos.has(this.getKeySeleccionTurnos(agenteId, dia));
    }

    toggleModoCambioTurno(): void {
        if (this.esModuloSoloVisualizacion) {
            alert('En este módulo solo se permite visualización de métricas.');
            return;
        }
        if (this.modoDiaIncompletoActivo) {
            this.modoDiaIncompletoActivo = false;
        }
        this.modoCambioTurnoActivo = !this.modoCambioTurnoActivo;
        this.celdasSeleccionadasTurnos.clear();
        this.objetivosSeleccionSnapshot = [];
        this.esperandoAperturaModalSeleccion = false;
        this.ultimaCeldaSeleccionManual = null;
        this.cerrarModalTipoCambioRapido();
    }

    toggleModoDiaIncompleto(): void {
        if (this.esModuloSoloVisualizacion) {
            alert('En este módulo solo se permite visualización de métricas.');
            return;
        }
        if (this.modoCambioTurnoActivo) {
            this.modoCambioTurnoActivo = false;
        }
        this.modoDiaIncompletoActivo = !this.modoDiaIncompletoActivo;
        this.celdasSeleccionadasTurnos.clear();
        this.objetivosSeleccionSnapshot = [];
        this.esperandoAperturaModalSeleccion = false;
        this.ultimaCeldaSeleccionManual = null;
        this.cerrarModalTipoCambioRapido();
    }

    private async aplicarCambioTurnoDesdeSeleccion(): Promise<void> {
        const objetivos = this.getObjetivosSeleccionados(0, 0);
        if (objetivos.length !== 2) {
            alert('Acción inválida');
            this.celdasSeleccionadasTurnos.clear();
            return;
        }

        const [solicitante, receptor] = objetivos;
        if (solicitante.dia !== receptor.dia) {
            alert('Acción inválida');
            this.celdasSeleccionadasTurnos.clear();
            return;
        }

        const dia = solicitante.dia;
        const moduloObjetivo = DEFAULT_CALENDAR_MODULE;
        if (this.esSupervisorAgente(solicitante.agenteId) || this.esSupervisorAgente(receptor.agenteId)) {
            alert('Acción inválida');
            this.celdasSeleccionadasTurnos.clear();
            return;
        }

        const solicitanteTurno = this.getTurnoIdPorModulo(
            solicitante.agenteId,
            this.selectedYear,
            this.selectedMonth,
            dia,
            moduloObjetivo,
        );
        const receptorTurno = this.getTurnoIdPorModulo(
            receptor.agenteId,
            this.selectedYear,
            this.selectedMonth,
            dia,
            moduloObjetivo,
        );
        if (!solicitanteTurno || !receptorTurno) {
            alert('Acción inválida');
            this.celdasSeleccionadasTurnos.clear();
            return;
        }

        const solicitanteVacaciones = this.tieneVacacionesEnDia(solicitante.agenteId, this.selectedYear, this.selectedMonth, dia);
        const receptorVacaciones = this.tieneVacacionesEnDia(receptor.agenteId, this.selectedYear, this.selectedMonth, dia);
        if (solicitanteVacaciones || receptorVacaciones) {
            alert('Acción inválida');
            this.celdasSeleccionadasTurnos.clear();
            return;
        }

        this.registrarAnimacionPendiente([
            `${solicitante.agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`,
            `${receptor.agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`,
        ], this.selectedYear, this.selectedMonth);

        this.tipoCambioRapidoSeleccionado = 'operador';
        this.cambioRapidoPendiente = {
            solicitanteId: solicitante.agenteId,
            receptorId: receptor.agenteId,
            dia,
            modulo: moduloObjetivo,
        };
        this.mostrandoModalTipoCambioRapido = true;
    }

    cerrarModalTipoCambioRapido(): void {
        if (this.guardandoCambioRapido) {
            return;
        }
        this.mostrandoModalTipoCambioRapido = false;
        this.cambioRapidoPendiente = null;
        this.celdasSeleccionadasTurnos.clear();
        this.objetivosSeleccionSnapshot = [];
    }

    async confirmarTipoCambioRapido(): Promise<void> {
        if (!this.cambioRapidoPendiente) {
            return;
        }
        const { solicitanteId, receptorId, dia, modulo } = this.cambioRapidoPendiente;
        this.guardandoCambioRapido = true;
        try {
            await firstValueFrom(
                this.cambiosTurnoService.intercambioDirecto({
                    solicitante_id: solicitanteId,
                    receptor_id: receptorId,
                    anio: this.selectedYear,
                    mes: this.selectedMonth,
                    dia,
                    modulo_calendario: modulo,
                    tipo_cambio: this.tipoCambioRapidoSeleccionado,
                }),
            );
            this.mostrandoModalTipoCambioRapido = false;
            this.cambioRapidoPendiente = null;
            this.celdasSeleccionadasTurnos.clear();
            this.objetivosSeleccionSnapshot = [];
            this.cargarAsignaciones();
            if (this.tipoCambioRapidoSeleccionado === 'empresa') {
                alert('Cambio por empresa aplicado correctamente.');
            } else {
                alert('Intercambio de turno aplicado correctamente.');
            }
        } catch {
            alert('No se pudo aplicar el cambio de turno.');
        } finally {
            this.guardandoCambioRapido = false;
        }
    }

    async toggleDiaIncompleto(agente: Agente, dia: number): Promise<void> {
        if (this.activeModule !== DEFAULT_CALENDAR_MODULE || this.esSupervisorAgente(agente.id)) {
            return;
        }
        if (this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, dia)) {
            alert('No se puede marcar incompleto un día de vacaciones.');
            return;
        }
        const asignacionTurno = this.getAsignacionTurnoDiaIncompleto(agente.id, dia);
        if (!asignacionTurno) {
            alert('No hay turno asignado en el día seleccionado.');
            return;
        }
        const moduloInvalido = this.getModuloSubsistenciaInvalidaDia(agente.id, dia);
        const actual = moduloInvalido != null;
        if (actual) {
            const confirmarQuitar = confirm('Este día ya está como incompleto. ¿Desea quitar la invalidación?');
            if (!confirmarQuitar) {
                return;
            }
            try {
                await firstValueFrom(
                    this.asignacionesService.marcarSubsistenciaInvalida(
                        agente.id,
                        this.selectedYear,
                        this.selectedMonth,
                        dia,
                        false,
                        moduloInvalido || asignacionTurno.modulo,
                    ),
                );
                this.cargarAsignaciones();
            } catch {
                alert('No se pudo actualizar el estado de día incompleto.');
            }
            return;
        }
        this.abrirModalDiaIncompleto(agente, dia, asignacionTurno);
    }

    private abrirModalDiaIncompleto(
        agente: Agente,
        dia: number,
        asignacionTurno?: { modulo: CalendarModule; turnoId: number; turno: Turno | null },
    ): void {
        const asignacion = asignacionTurno || this.getAsignacionTurnoDiaIncompleto(agente.id, dia);
        if (!asignacion?.turnoId) {
            alert('No hay turno asignado para calcular día incompleto.');
            return;
        }
        const turnoId = asignacion.turnoId;
        const moduloTurno = asignacion.modulo;
        const turno = asignacion.turno || this.getTurnoPorModuloId(turnoId, moduloTurno) || this.turnosPorId[turnoId];
        if (!turno?.hora_inicio || !turno?.hora_fin) {
            alert('El turno seleccionado no tiene horario válido.');
            return;
        }
        const turnoInicio = turno.hora_inicio.slice(0, 5);
        const turnoFin = turno.hora_fin.slice(0, 5);
        const turnoInicioMin = this.toMinutes(turnoInicio);
        const turnoFinMin = this.toMinutes(turnoFin);
        const duracionTurnoMin = this.intervalMinutes(turnoInicioMin, turnoFinMin);
        if (duracionTurnoMin <= 0) {
            alert('No se pudo calcular la duración del turno.');
            return;
        }

        let franjaNombre = 'Sin franja';
        let franjaHoraInicio = '';
        let franjaHoraFin = '';
        let coberturaFranjaMin = duracionTurnoMin;
        let maxOverlap = 0;
        for (const franja of this.franjas || []) {
            const inicioFranja = this.toMinutes(franja.hora_inicio.slice(0, 5));
            const finFranja = this.toMinutes(franja.hora_fin.slice(0, 5));
            const overlap = this.overlapMinutes(turnoInicioMin, turnoFinMin, inicioFranja, finFranja);
            if (overlap > maxOverlap) {
                maxOverlap = overlap;
                franjaNombre = franja.nombre;
                franjaHoraInicio = franja.hora_inicio.slice(0, 5);
                franjaHoraFin = franja.hora_fin.slice(0, 5);
                coberturaFranjaMin = overlap;
            }
        }
        const maxTrabajoMin = Math.max(1, Math.min(duracionTurnoMin, coberturaFranjaMin));
        const horaInicioReal = turnoInicio;
        const horaSalidaEsperada = this.addMinutesToClock(turnoInicio, maxTrabajoMin);
        const horaFinDefault = this.addMinutesToClock(horaInicioReal, Math.max(0, maxTrabajoMin - 1));

        this.modalDiaIncompleto = {
            agenteId: agente.id,
            agenteNombre: `${agente.nombre} ${agente.apellido || ''}`.trim(),
            anio: this.selectedYear,
            mes: this.selectedMonth,
            dia,
            moduloCalendario: moduloTurno,
            turnoId,
            turnoCodigo: this.getCodigoTurnoVisual(turno.codigo),
            turnoHoraInicio: turnoInicio,
            turnoHoraFin: turnoFin,
            duracionTurnoMin,
            franjaNombre,
            franjaHoraInicio,
            franjaHoraFin,
            coberturaFranjaMin,
            horaInicioReal,
            horaFinReal: horaFinDefault,
            horaSalidaEsperada,
            turnoInicioBaseMin: turnoInicioMin,
            maxTrabajoMin,
            error: '',
        };
        this.mostrandoModalDiaIncompleto = true;
    }

    cerrarModalDiaIncompleto(): void {
        if (this.guardandoModalDiaIncompleto) {
            return;
        }
        this.mostrandoModalDiaIncompleto = false;
        this.modalDiaIncompleto.error = '';
    }

    private intervalMinutes(start: number, end: number): number {
        if (!Number.isFinite(start) || !Number.isFinite(end)) {
            return 0;
        }
        return end >= start ? end - start : (1440 - start) + end;
    }

    private overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
        const expand = (s: number, e: number): Array<[number, number]> => (e >= s ? [[s, e]] : [[s, 1440], [0, e]]);
        let total = 0;
        for (const [sa, ea] of expand(aStart, aEnd)) {
            for (const [sb, eb] of expand(bStart, bEnd)) {
                const left = Math.max(sa, sb);
                const right = Math.min(ea, eb);
                if (right > left) {
                    total += right - left;
                }
            }
        }
        return total;
    }

    private addMinutesToClock(baseHHmm: string, minutesToAdd: number): string {
        const base = this.toMinutes(baseHHmm);
        const result = ((base + minutesToAdd) % 1440 + 1440) % 1440;
        const hh = String(Math.floor(result / 60)).padStart(2, '0');
        const mm = String(result % 60).padStart(2, '0');
        return `${hh}:${mm}`;
    }

    private formatMinutesHuman(minutes: number): string {
        const safe = Math.max(0, Math.trunc(Number(minutes) || 0));
        const hh = Math.floor(safe / 60);
        const mm = safe % 60;
        return `${hh}h ${String(mm).padStart(2, '0')}m`;
    }

    getDiaIncompletoDuracionTurno(): string {
        return this.formatMinutesHuman(this.modalDiaIncompleto.duracionTurnoMin);
    }

    async confirmarModalDiaIncompleto(): Promise<void> {
        const data = this.modalDiaIncompleto;
        data.error = '';
        if (!data.agenteId) {
            data.error = 'Operador inválido.';
            return;
        }
        if (!data.horaInicioReal || !data.horaFinReal) {
            data.error = 'Debe completar hora de inicio y hora de fin.';
            return;
        }
        const inicioMin = this.toMinutes(data.horaInicioReal);
        const finMin = this.toMinutes(data.horaFinReal);
        const inicioDesdeTurnoMin = this.intervalMinutes(data.turnoInicioBaseMin, inicioMin);
        const finDesdeTurnoMin = this.intervalMinutes(data.turnoInicioBaseMin, finMin);
        if (finDesdeTurnoMin <= inicioDesdeTurnoMin) {
            data.error = 'La hora fin debe ser posterior a la hora inicio.';
            return;
        }
        if (inicioDesdeTurnoMin >= data.maxTrabajoMin) {
            data.error = `La hora de entrada debe ser antes de la salida esperada (${data.horaSalidaEsperada}).`;
            return;
        }
        if (finDesdeTurnoMin > data.maxTrabajoMin) {
            data.error = `La hora de salida no puede superar ${data.horaSalidaEsperada}.`;
            return;
        }

        try {
            this.guardandoModalDiaIncompleto = true;
            await firstValueFrom(
                this.asignacionesService.marcarSubsistenciaInvalida(
                    data.agenteId,
                    data.anio,
                    data.mes,
                    data.dia,
                    true,
                    data.moduloCalendario || DEFAULT_CALENDAR_MODULE,
                    data.horaInicioReal,
                    data.horaFinReal,
                ),
            );
            this.mostrandoModalDiaIncompleto = false;
            this.cargarAsignaciones();
        } catch {
            data.error = 'No se pudo guardar el día incompleto.';
        } finally {
            this.guardandoModalDiaIncompleto = false;
        }
    }

    private parseDateOnly(isoDate: string): Date {
        const [year, month, day] = isoDate.split('-').map(Number);
        return new Date(year, month - 1, day);
    }

    private formatDateOnly(date: Date): string {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    private getFechaAnclaCiclo(regla: AsignacionCalendario): string {
        if (regla.clase_turno !== '4-2') {
            return regla.fecha_inicio;
        }

        const reglasAgenteClase = this.reglasCalendario
            .filter(
                (r) =>
                    r.agente_id === regla.agente_id &&
                    r.modulo_calendario === regla.modulo_calendario &&
                    r.clase_turno === regla.clase_turno,
            )
            .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));

        let actual = regla;
        let huboCambio = true;

        while (huboCambio) {
            huboCambio = false;
            const inicioActual = this.parseDateOnly(actual.fecha_inicio);

            for (const candidata of reglasAgenteClase) {
                if (candidata.id === actual.id) {
                    continue;
                }

                const finCandidata = this.parseDateOnly(candidata.fecha_fin);
                const diaSiguiente = new Date(finCandidata);
                diaSiguiente.setDate(diaSiguiente.getDate() + 1);

                if (candidata.fecha_inicio < actual.fecha_inicio && diaSiguiente >= inicioActual) {
                    actual = candidata;
                    huboCambio = true;
                    break;
                }
            }
        }

        return actual.fecha_inicio;
    }

    private esDiaLaboralPorClase(fecha: Date, clase: ShiftClass, fechaInicioISO: string): boolean {
        void fecha;
        void clase;
        void fechaInicioISO;
        // Regla flexible: 4-2 y 5-2 no bloquean asignación por día.
        return true;
    }

    private claseTurnoDeCatalogo(turno: Turno): ShiftClass | null {
        const source = `${(turno.codigo || '').toLowerCase()} ${(turno.nombre || '').toLowerCase()}`;
        if (/5[\s_-]?2/.test(source)) {
            return '5-2';
        }
        if (/4[\s_-]?2/.test(source)) {
            return '4-2';
        }
        return null;
    }

    private esNoLaborable(year: number, month: number, day: number): boolean {
        const date = new Date(year, month - 1, day);
        const dayOfWeek = date.getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) return true;
        const mmdd = `${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
        return AsignacionComponent.FERIADOS_EC.includes(mmdd);
    }

    private esModuloEspecialTipoAsignacion(modulo: CalendarModule): boolean {
        return modulo === 'supervisores'
            || modulo === 'sobretiempos'
            || modulo === 'subsistencias'
            || modulo === 'vacaciones';
    }

    private debeCambiarSoloCatalogoTurnos(modulo: CalendarModule): boolean {
        if (!this.mostrarPanelTipoAsignacion) {
            return false;
        }
        return modulo !== DEFAULT_CALENDAR_MODULE && !this.esModuloEspecialTipoAsignacion(modulo);
    }

    seleccionarCalendario(modulo: CalendarModule): void {
        const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
        const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
        const shell = typeof document !== 'undefined'
            ? (document.querySelector('.calendar-carousel-shell') as HTMLElement | null)
            : null;
        const shellTop = shell?.scrollTop ?? 0;
        const shellLeft = shell?.scrollLeft ?? 0;

        if (
            modulo === DEFAULT_CALENDAR_MODULE
            && this.moduloSeleccionRapidaTipoAsignacion !== DEFAULT_CALENDAR_MODULE
        ) {
            this.moduloSeleccionRapidaTipoAsignacion = DEFAULT_CALENDAR_MODULE;
            this.cargarTurnosModuloWizard(DEFAULT_CALENDAR_MODULE);
            this.invalidateViewMemoCaches();
        }

        if (this.debeCambiarSoloCatalogoTurnos(modulo)) {
            this.moduloSeleccionRapidaTipoAsignacion = modulo;
            this.cargarTurnosModuloWizard(modulo);
            this.invalidateViewMemoCaches();
            return;
        }
        if (modulo === this.activeModule) {
            return;
        }
        if ((modulo === 'vacaciones' || modulo === 'sobretiempos') && this.modoAsignacionMultiple !== 'simple') {
            this.modoAsignacionMultiple = 'simple';
            this.turnosRapidosSeleccionados = [];
        }
        this.cargarTurnosModuloWizard(modulo);
        this.activeModule = modulo;
        this.activeModuleLabel =
            this.calendarModules.find((item) => item.key === this.activeModule)?.label || 'Turnos';
        if (this.activeModule !== DEFAULT_CALENDAR_MODULE) {
            this.moduloSeleccionRapidaTipoAsignacion = this.activeModule;
            this.modoDiaIncompletoActivo = false;
        } else {
            this.moduloSeleccionRapidaTipoAsignacion = DEFAULT_CALENDAR_MODULE;
        }
        this.invalidateViewMemoCaches();
        this.cargarAsignaciones();
        this.location.replaceState(this.router.serializeUrl(this.router.createUrlTree(['/asignacion', modulo])));

        requestAnimationFrame(() => {
            if (typeof window !== 'undefined') {
                window.scrollTo({ top: scrollY, left: scrollX, behavior: 'auto' });
            }
            const shellActual = typeof document !== 'undefined'
                ? (document.querySelector('.calendar-carousel-shell') as HTMLElement | null)
                : null;
            if (shellActual) {
                shellActual.scrollTop = shellTop;
                shellActual.scrollLeft = shellLeft;
            }
        });
    }

    getModuloTabActivoTipoAsignacion(): CalendarModule {
        const moduloRapido = this.moduloSeleccionRapidaTipoAsignacion || DEFAULT_CALENDAR_MODULE;
        if (
            this.mostrarPanelTipoAsignacion
            && !this.esModuloEspecialTipoAsignacion(moduloRapido)
        ) {
            return moduloRapido;
        }
        if (this.modoAsignacionMultiple !== 'simple' && this.activeModule === DEFAULT_CALENDAR_MODULE) {
            return moduloRapido;
        }
        return this.activeModule;
    }

    onSelectedYearChange(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }

        const nextYear = Math.max(2020, Math.min(2100, parsed));
        const direction = nextYear >= this.selectedYear ? 'next' : 'prev';
        this.selectedYear = nextYear;
        this.suprimirAutoOpenCalendario = false; // al cambiar año, permitir auto-open si vacío
        this.invalidateViewMemoCaches();
        this.activarAnimacionCarrusel(direction);
        this.actualizarDaysCache();
        this.programarCargaPostAnimacion();
    }

    onSelectedMonthChange(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }

        const nextMonth = Math.max(1, Math.min(12, parsed));
        const direction = nextMonth >= this.selectedMonth ? 'next' : 'prev';
        this.selectedMonth = nextMonth;
        this.invalidateViewMemoCaches();
        this.activarAnimacionCarrusel(direction);
        this.actualizarDaysCache();
        this.programarCargaPostAnimacion();
    }

    private activarAnimacionCarrusel(direction: 'next' | 'prev'): void {
        if (this.calendarAnimResetHandle) {
            clearTimeout(this.calendarAnimResetHandle);
            this.calendarAnimResetHandle = null;
        }

        this.calendarAnimClass = direction === 'next' ? 'month-shift-forward' : 'month-shift-backward';
        this.calendarAnimResetHandle = setTimeout(() => {
            this.calendarAnimClass = '';
            this.calendarAnimResetHandle = null;
        }, 520);
    }

    private programarCargaPostAnimacion(): void {
        if (this.monthDataLoadHandle) {
            clearTimeout(this.monthDataLoadHandle);
            this.monthDataLoadHandle = null;
        }
        this.monthDataLoadHandle = setTimeout(() => {
            this.monthDataLoadHandle = null;
            this.cargarAsignaciones();
        }, 500);
    }

    abrirModalAlcance(accion: 'eliminar_calendario'): void {
        this.cerrarIndicadores();
        this.accionPendiente = accion;
        this.alcanceSeleccionado = 'mes';
        this.mostrandoModalAlcance = true;
    }

    cerrarModalAlcance(): void {
        this.mostrandoModalAlcance = false;
        this.accionPendiente = null;
    }

    confirmarModalAlcance(): void {
        if (!this.accionPendiente) {
            this.cerrarModalAlcance();
            return;
        }

        const alcance = this.alcanceSeleccionado;
        this.cerrarModalAlcance();

        void this.ejecutarEliminacionCalendario(alcance);
    }

    eliminarCalendario(): void {
        if (this.esModuloSoloVisualizacion) {
            alert('En este módulo solo se permite visualización de métricas.');
            return;
        }
        this.abrirModalAlcance('eliminar_calendario');
    }

    abrirModalCambiosTurno(): void {
        this.cerrarIndicadores();
        this.mesCambioTurnos = this.selectedMonth;
        this.diaCambioTurnos = 1;
        this.busquedaOperadorCambioTurno = '';
        this.operadorCambioTurnoSeleccionadoId = null;
        this.mostrandoModalCambiosTurno = true;
    }

    cerrarModalCambiosTurno(): void {
        this.mostrandoModalCambiosTurno = false;
        this.busquedaOperadorCambioTurno = '';
        this.operadorCambioTurnoSeleccionadoId = null;
    }

    onCambioDiaCambioTurnos(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }
        const maxDay = this.getDaysInMonth(this.mesCambioTurnos).length;
        this.diaCambioTurnos = Math.max(1, Math.min(maxDay, parsed));
        if (this.operadorCambioTurnoSeleccionadoId != null) {
            const valido = this.getOperadoresConOpcionesCambioPorNombre().some((a) => a.id === this.operadorCambioTurnoSeleccionadoId);
            if (!valido) {
                this.operadorCambioTurnoSeleccionadoId = null;
            }
        }
    }

    onCambioMesCambioTurnos(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }
        this.mesCambioTurnos = Math.max(1, Math.min(12, parsed));
        const maxDay = this.getDaysInMonth(this.mesCambioTurnos).length;
        if (this.diaCambioTurnos > maxDay) {
            this.diaCambioTurnos = maxDay;
        }
        if (this.operadorCambioTurnoSeleccionadoId != null) {
            const valido = this.getOperadoresConOpcionesCambioPorNombre().some((a) => a.id === this.operadorCambioTurnoSeleccionadoId);
            if (!valido) {
                this.operadorCambioTurnoSeleccionadoId = null;
            }
        }
        if (this.selectedMonth !== this.mesCambioTurnos) {
            this.selectedMonth = this.mesCambioTurnos;
            this.actualizarDaysCache();
            this.cargarAsignaciones();
        }
    }

    getDiasMesCambioTurnos(): number[] {
        return this.getDaysInMonth(this.mesCambioTurnos);
    }

    getTotalOpcionesDiaCambio(dia: number): number {
        return this.agentes.filter((agente) => {
            if (this.esSupervisorAgente(agente.id)) {
                return false;
            }
            const turnoId = this.getTurnoIdPorModulo(
                agente.id,
                this.selectedYear,
                this.mesCambioTurnos,
                dia,
                DEFAULT_CALENDAR_MODULE,
            );
            if (!turnoId) {
                return false;
            }
            return this.getOperadoresCambioDisponiblesPara(
                agente.id,
                dia,
                this.mesCambioTurnos,
                DEFAULT_CALENDAR_MODULE,
            ).length > 0;
        }).length;
    }

    seleccionarDiaDesdeCalendarioCambio(dia: number): void {
        this.diaCambioTurnos = dia;
        if (this.operadorCambioTurnoSeleccionadoId != null) {
            const valido = this.getOperadoresConOpcionesCambioPorNombre().some((a) => a.id === this.operadorCambioTurnoSeleccionadoId);
            if (!valido) {
                this.operadorCambioTurnoSeleccionadoId = null;
            }
        }
    }

    private async asegurarReglasCalendarioRecientes(): Promise<void> {
        const ahora = Date.now();
        if (this.reglasCalendarioTodos.length > 0 && (ahora - this.reglasCalendarioLoadedAt) < 30_000) {
            return;
        }
        await this.recargarReglasCalendarioAsync();
        this.reglasCalendarioLoadedAt = Date.now();
    }

    private recargarReglasCalendarioAsync(): Promise<void> {
        return new Promise((resolve) => {
            const requests = this.calendarModules.map((m) =>
                this.asignacionesCalendarioService.getActivas(m.key),
            );
            forkJoin(requests).subscribe({
                next: (results) => {
                    this.reglasCalendarioTodos = results.reduce<AsignacionCalendario[]>(
                        (acc, current) => acc.concat(current || []),
                        [],
                    );
                    this.reglasCalendario = this.reglasCalendarioTodos.filter(
                        (r) => r.modulo_calendario === this.activeModule,
                    );
                    this.reglasCalendarioLoadedAt = Date.now();
                    resolve();
                },
                error: () => {
                    this.reglasCalendario = [];
                    this.reglasCalendarioTodos = [];
                    resolve();
                },
            });
        });
    }

    // Obtener inicial del módulo de calendario
    getModuloColorAnual(modulo: CalendarModule): string {
        return this.getModuloThemeColor(modulo);
    }

    getClaseSemaforoDiaCambio(dia: number): 'dia-semaforo-rojo' | 'dia-semaforo-amarillo' | 'dia-semaforo-verde' {
        const total = this.getTotalOpcionesDiaCambio(dia);
        if (total === 0) {
            return 'dia-semaforo-rojo';
        }
        if (total < 3) {
            return 'dia-semaforo-amarillo';
        }
        return 'dia-semaforo-verde';
    }

    getAsignacionesAgenteEnMes(anio: number, mes: number, agenteId: number): number {
        const dias = this.getDaysInMonth(mes);
        return dias.filter((dia) => !!this.getTurnoIdCelda(agenteId, anio, mes, dia)).length;
    }

    getOperadoresConOpcionesCambioPorNombre(): Agente[] {
        const day = this.diaCambioTurnos;
        const filtro = this.busquedaOperadorCambioTurno.trim().toLowerCase();
        return this.agentes
            .filter((agente) => {
                if (this.esSupervisorAgente(agente.id)) {
                    return false;
                }
                const turnoId = this.getTurnoIdPorModulo(
                    agente.id,
                    this.selectedYear,
                    this.mesCambioTurnos,
                    day,
                    DEFAULT_CALENDAR_MODULE,
                );
                if (!turnoId) {
                    return false;
                }
                const opciones = this.getOperadoresCambioDisponiblesPara(
                    agente.id,
                    day,
                    this.mesCambioTurnos,
                    DEFAULT_CALENDAR_MODULE,
                );
                if (!opciones.length) {
                    return false;
                }
                if (!filtro) {
                    return true;
                }
                const nombre = `${agente.nombre} ${agente.apellido || ''}`.trim().toLowerCase();
                return nombre.includes(filtro);
            })
            .sort((a, b) => `${a.nombre} ${a.apellido || ''}`.localeCompare(`${b.nombre} ${b.apellido || ''}`));
    }

    getOperadorCambioTurnoSeleccionado(): Agente | null {
        if (!this.operadorCambioTurnoSeleccionadoId) {
            return null;
        }
        return this.agentes.find((a) => a.id === this.operadorCambioTurnoSeleccionadoId) || null;
    }

    getNombreOperadorCambioSeleccionado(): string {
        const operador = this.getOperadorCambioTurnoSeleccionado();
        if (!operador) {
            return 'Sin seleccionar';
        }
        return `${operador.nombre} ${operador.apellido || ''}`.trim();
    }

    getTurnoCodigoPorAgenteDia(agenteId: number, dia: number): string {
        const turnoId = this.getTurnoIdPorModulo(
            agenteId,
            this.selectedYear,
            this.mesCambioTurnos,
            dia,
            DEFAULT_CALENDAR_MODULE,
        );
        return this.getTurnoCodigoDisplay(turnoId) || '—';
    }

    getEmparejamientosOperadorSeleccionado(): Array<{ receptor: Agente; turnoSolicitante: string; turnoReceptor: string }> {
        const solicitante = this.getOperadorCambioTurnoSeleccionado();
        if (!solicitante) {
            return [];
        }
        const dia = this.diaCambioTurnos;
        const turnoSolicitante = this.getTurnoCodigoPorAgenteDia(solicitante.id, dia);
        return this.getOperadoresCambioDisponiblesPara(solicitante.id, dia, this.mesCambioTurnos, DEFAULT_CALENDAR_MODULE)
            .map((receptor) => ({
                receptor,
                turnoSolicitante,
                turnoReceptor: this.getTurnoCodigoPorAgenteDia(receptor.id, dia),
            }));
    }

    getTurnosDisponiblesEmparejamiento(): string[] {
        const turnos = new Set<string>();
        const solicitante = this.getOperadorCambioTurnoSeleccionado();
        if (!solicitante) {
            return [];
        }
        const dia = this.diaCambioTurnos;
        const turnoOrigen = this.getTurnoCodigoPorAgenteDia(solicitante.id, dia);
        if (turnoOrigen !== '—') {
            turnos.add(turnoOrigen);
        }
        for (const item of this.getEmparejamientosOperadorSeleccionado()) {
            if (item.turnoReceptor !== '—') {
                turnos.add(item.turnoReceptor);
            }
        }
        return Array.from(turnos);
    }

    getTotalOpcionesEmparejamientoSeleccionado(): number {
        return this.getEmparejamientosOperadorSeleccionado().length;
    }

    getAgendaCambiosTurnoDia(): Array<{ agente: Agente; turnoId: number; turnoCodigo: string; totalOpciones: number }> {
        const day = this.diaCambioTurnos;
        return this.agentes
            .map((agente) => {
                if (this.esSupervisorAgente(agente.id)) {
                    return null;
                }
                const turnoId = this.getTurnoIdPorModulo(
                    agente.id,
                    this.selectedYear,
                    this.mesCambioTurnos,
                    day,
                    DEFAULT_CALENDAR_MODULE,
                );
                if (!turnoId) {
                    return null;
                }
                const opciones = this.getOperadoresCambioDisponiblesPara(
                    agente.id,
                    day,
                    this.mesCambioTurnos,
                    DEFAULT_CALENDAR_MODULE,
                );
                if (!opciones.length) {
                    return null;
                }
                return {
                    agente,
                    turnoId,
                    turnoCodigo: this.getTurnoCodigoDisplay(turnoId),
                    totalOpciones: opciones.length,
                };
            })
            .filter((item): item is { agente: Agente; turnoId: number; turnoCodigo: string; totalOpciones: number } => !!item)
            .sort((a, b) => `${a.agente.nombre} ${a.agente.apellido || ''}`.localeCompare(`${b.agente.nombre} ${b.agente.apellido || ''}`));
    }

    iniciarCambioTurnoDesdeAgenda(agente: Agente): void {
        const dia = this.diaCambioTurnos;
        this.selectedMonth = this.mesCambioTurnos;
        this.actualizarDaysCache();
        this.cargarAsignaciones();
        this.cerrarModalCambiosTurno();
        this.abrirModalDia(agente, dia);
        this.modalDia.moduloEdicion = DEFAULT_CALENDAR_MODULE;
        this.modalDia.turnoId = this.getTurnoIdPorModulo(
            agente.id,
            this.selectedYear,
            this.mesCambioTurnos,
            dia,
            DEFAULT_CALENDAR_MODULE,
        );
        this.modalDia.solicitarCambioTurno = true;
        this.modalDia.tipoCambioTurno = 'operador';
        const opciones = this.getOperadoresCambioDisponiblesPara(
            agente.id,
            dia,
            this.mesCambioTurnos,
            DEFAULT_CALENDAR_MODULE,
        );
        this.modalDia.agenteCambioId = opciones[0]?.id ?? null;
    }

    iniciarCambioEmpresaDesdeAgenda(agente: Agente): void {
        const dia = this.diaCambioTurnos;
        this.selectedMonth = this.mesCambioTurnos;
        this.actualizarDaysCache();
        this.cargarAsignaciones();
        this.cerrarModalCambiosTurno();
        this.abrirModalDia(agente, dia);
        this.modalDia.moduloEdicion = DEFAULT_CALENDAR_MODULE;
        this.modalDia.turnoId = this.getTurnoIdPorModulo(
            agente.id,
            this.selectedYear,
            this.mesCambioTurnos,
            dia,
            DEFAULT_CALENDAR_MODULE,
        );
        this.modalDia.solicitarCambioTurno = true;
        this.modalDia.tipoCambioTurno = 'empresa';
        const opciones = this.getOperadoresCambioDisponiblesPara(
            agente.id,
            dia,
            this.mesCambioTurnos,
            DEFAULT_CALENDAR_MODULE,
        );
        this.modalDia.agenteCambioId = opciones[0]?.id ?? null;
    }

    iniciarCambioTurnoDesdeSeleccion(): void {
        const operador = this.getOperadorCambioTurnoSeleccionado();
        if (!operador) {
            return;
        }
        this.iniciarCambioTurnoDesdeAgenda(operador);
    }

    iniciarCambioTurnoDesdeSeleccionCon(receptorId: number): void {
        const operador = this.getOperadorCambioTurnoSeleccionado();
        if (!operador) {
            return;
        }
        this.iniciarCambioTurnoDesdeAgenda(operador);
        this.modalDia.agenteCambioId = receptorId;
    }

    iniciarCambioEmpresaDesdeSeleccion(): void {
        const operador = this.getOperadorCambioTurnoSeleccionado();
        if (!operador) {
            return;
        }
        this.iniciarCambioEmpresaDesdeAgenda(operador);
    }

    iniciarCambioEmpresaDesdeSeleccionCon(receptorId: number): void {
        const operador = this.getOperadorCambioTurnoSeleccionado();
        if (!operador) {
            return;
        }
        this.iniciarCambioEmpresaDesdeAgenda(operador);
        this.modalDia.agenteCambioId = receptorId;
    }

    private async ejecutarEliminacionCalendario(alcance: 'mes' | 'anio'): Promise<void> {
        if (!this.selectedYear || !this.selectedMonth) return;

        const descripcion =
            alcance === 'anio'
                ? `todo el año ${this.selectedYear}`
                : `${this.getMonthName(this.selectedMonth)} ${this.selectedYear}`;

        if (!confirm(`¿Eliminar todas las secciones de ${descripcion}? Esto también limpiará turnos diarios.`)) {
            return;
        }

        const mesesObjetivo = alcance === 'anio' ? this.months : [this.selectedMonth];
        const modulosObjetivo = this.calendarModules.map((m) => m.key);
        let ok = 0;
        let errores = 0;

        this.cargando = true;
        this.mostrandoProgresoBulk = true;
        const totalOperaciones = (this.agentes.length * mesesObjetivo.length * modulosObjetivo.length) + (mesesObjetivo.length * modulosObjetivo.length);
        let procesadas = 0;

        try {
            for (const mesObjetivo of mesesObjetivo) {
                for (const modulo of modulosObjetivo) {
                    for (const agente of this.agentes) {
                        this.progresoBulkTexto = `Eliminando secciones (${procesadas}/${totalOperaciones})`;
                        this.progresoBulkPct = Math.round((procesadas / Math.max(totalOperaciones, 1)) * 100);

                        try {
                            await firstValueFrom(
                                this.asignacionesCalendarioService.desasignarPorMes(
                                    agente.id,
                                    modulo,
                                    this.selectedYear,
                                    mesObjetivo,
                                    {
                                        eliminarBase: true,
                                        resetHistorico: alcance === 'anio',
                                    },
                                ),
                            );
                            ok += 1;
                        } catch (err: any) {
                            if (err?.status === 404) {
                                ok += 1;
                            } else {
                                errores += 1;
                            }
                        }

                        procesadas += 1;
                    }

                    try {
                        const asignacionesMes = await firstValueFrom(
                            this.asignacionesService.getAsignaciones(this.selectedYear, mesObjetivo, modulo),
                        );
                        const payloadLimpieza = asignacionesMes
                            .map((item) => ({
                                agente_id: item.agente_id,
                                anio: item.anio,
                                mes: item.mes,
                                dia: item.dia,
                                turno_id: null,
                                modulo_calendario: modulo,
                            }));

                        if (payloadLimpieza.length) {
                            await firstValueFrom(this.asignacionesService.bulkAsignarTurnos(payloadLimpieza));
                        }
                        ok += 1;
                    } catch {
                        errores += 1;
                    }

                    procesadas += 1;
                }
            }

            try {
                await firstValueFrom(this.asignacionesCalendarioService.resetOperativo());
            } catch {
                errores += 1;
            }

            this.progresoBulkTexto = `Eliminando secciones (${totalOperaciones}/${totalOperaciones})`;
            this.progresoBulkPct = 100;
            this.cargarAsignaciones();

            if (errores > 0) {
                alert(`Eliminación completada con observaciones. Correctas: ${ok}, con error: ${errores}.`);
                return;
            }

            alert('Se eliminaron todas las secciones correctamente.');
        } catch {
            alert('No se pudo completar la eliminación de secciones.');
        } finally {
            this.cargando = false;
            this.mostrandoProgresoBulk = false;
        }
    }

    private async ejecutarBulkConProgreso(payload: any[], titulo: string): Promise<any[]> {
        const CHUNK_SIZE = 250;
        const total = payload.length;
        if (!total) {
            return [];
        }

        const results: any[] = [];
        this.cargando = true;
        this.mostrandoProgresoBulk = true;
        this.progresoBulkPct = 0;
        this.progresoBulkTexto = `${titulo} (0/${total})`;

        try {
            for (let index = 0; index < total; index += CHUNK_SIZE) {
                const chunk = payload.slice(index, index + CHUNK_SIZE);
                const response = await firstValueFrom(this.asignacionesService.bulkAsignarTurnos(chunk));

                if (Array.isArray(response)) {
                    results.push(...response);
                }

                const procesados = Math.min(index + chunk.length, total);
                this.progresoBulkPct = Math.round((procesados / total) * 100);
                this.progresoBulkTexto = `${titulo} (${procesados}/${total})`;
            }

            return results;
        } finally {
            this.cargando = false;
            this.mostrandoProgresoBulk = false;
        }
    }

    getTurnoIdCelda(agente_id: number, anio: number, mes: number, dia: number): number | null {
        if (!this.esAgenteActivo(agente_id)) {
            return null;
        }
        const key = `${agente_id}-${anio}-${mes}-${dia}`;
        const vacacionesTurno = this.asignacionesVacaciones[key];
        if (vacacionesTurno != null && vacacionesTurno !== 0) {
            return vacacionesTurno;
        }
        if (this.tieneVacacionesEnDia(agente_id, anio, mes, dia) && this.activeModule !== 'vacaciones') {
            return null;
        }
        // En vista default, los supervisores reflejan su calendario propio.
        if (this.activeModule === DEFAULT_CALENDAR_MODULE && this.esSupervisorAgente(agente_id)) {
            return this.getTurnoIdPorModulo(agente_id, anio, mes, dia, 'supervisores');
        }
        const value = this.activeModule === 'supervisores'
            ? this.asignaciones[key]
            : this.activeModule === DEFAULT_CALENDAR_MODULE
                ? (this.asignaciones[key] ?? this.asignacionesDefault[key])
                : this.asignaciones[key];
        if (value == null || value === 0) {
            return null;
        }
        return value;
    }

    abrirModalDia(agente: Agente, dia: number): void {
        this.cerrarIndicadores();
        if (this.celdasSeleccionadasTurnos.size < 2) {
            this.objetivosSeleccionSnapshot = [];
        }
        if (!this.esAgenteActivo(agente.id)) {
            this.abrirModalOperadorInactivo(agente);
            return;
        }
        if (this.activeModule === 'subsistencias') {
            return;
        }
        if (
            this.activeModule !== 'vacaciones' &&
            this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, dia)
        ) {
            alert('No se puede asignar un turno en el dia seleccionado por motivo de vacaciones');
            return;
        }
        if (this.activeModule === 'sobretiempos') {
            this.router.navigate(['/sobretiempos'], {
                queryParams: {
                    agente_id: agente.id,
                    anio: this.selectedYear,
                    mes: this.selectedMonth,
                    dia,
                },
            });
            return;
        }

        let turnoId = this.getTurnoIdCelda(agente.id, this.selectedYear, this.selectedMonth, dia);
        const key = `${agente.id}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        const registro = this.asignacionesObj[key];
        const horaInicio = registro?.hora_inicio ? String(registro.hora_inicio).substring(0, 5) : '';
        const horaFin = registro?.hora_fin ? String(registro.hora_fin).substring(0, 5) : '';
        const esSupervisor = this.esSupervisorAgente(agente.id);
        let moduloEdicion: CalendarModule = this.activeModule;
        if (this.activeModule === DEFAULT_CALENDAR_MODULE && esSupervisor) {
            // Supervisores visibles en default, pero editables solo en su módulo.
            moduloEdicion = 'supervisores';
            turnoId = this.getTurnoIdPorModulo(agente.id, this.selectedYear, this.selectedMonth, dia, 'supervisores');
        }
        if (this.activeModule === 'supervisores' && this.esSupervisorAgente(agente.id)) {
            moduloEdicion = 'supervisores';
            turnoId = this.getTurnoIdPorModulo(agente.id, this.selectedYear, this.selectedMonth, dia, 'supervisores');
        }
        this.modalDia = {
            agenteId: agente.id,
            agenteNombre: `${agente.nombre} ${agente.apellido || ''}`.trim(),
            anio: this.selectedYear,
            mes: this.selectedMonth,
            dia,
            turnoId,
            horaInicio,
            horaFin,
            solicitarCambioTurno: false,
            tipoCambioTurno: 'operador',
            agenteCambioId: null,
            modoAsignacionExtra: 'modulo',
            claseSobretiempo: '50',
            moduloEdicion,
        };
        this.cargarTurnosCatalogo();
        this.mostrandoModalDia = true;
    }

    onDoubleClickCelda(agente: Agente, dia: number, event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();
        if (this.activeModule !== 'sobretiempos' && this.activeModule !== DEFAULT_CALENDAR_MODULE) {
            return;
        }
        if (!agente.activo) {
            this.abrirModalOperadorInactivo(agente);
            return;
        }
        if (this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, dia)) {
            alert('No se puede registrar sobretiempo en un día con vacaciones.');
            return;
        }
        const objetivos = this.getObjetivosSobretiempoRapido(agente.id, dia);
        if (!objetivos.length) {
            return;
        }
        this.abrirModalSobretiempoRapido(agente, dia, objetivos);
    }

    private getObjetivosSobretiempoRapido(agenteIdFallback: number, diaFallback: number): Array<{ agenteId: number; dia: number; turnoBaseId: number }> {
        const base = this.getObjetivosSeleccionados(agenteIdFallback, diaFallback);
        const out: Array<{ agenteId: number; dia: number; turnoBaseId: number }> = [];
        for (const obj of base) {
            if (this.tieneVacacionesEnDia(obj.agenteId, this.selectedYear, this.selectedMonth, obj.dia)) {
                continue;
            }
            const turnoBaseId = this.getTurnoIdPorModulo(
                obj.agenteId,
                this.selectedYear,
                this.selectedMonth,
                obj.dia,
                DEFAULT_CALENDAR_MODULE,
            ) || 0;
            out.push({ agenteId: obj.agenteId, dia: obj.dia, turnoBaseId });
        }
        return out;
    }

    private abrirModalSobretiempoRapido(
        agente: Agente,
        dia: number,
        objetivos: Array<{ agenteId: number; dia: number; turnoBaseId: number }>,
    ): void {
        this.cargarTurnosCatalogo();
        this.cargarTurnosModuloWizard(DEFAULT_CALENDAR_MODULE);
        this.objetivosSobretiempoRapido = objetivos;
        const turnosConBase = objetivos
            .map((item) => Number(item.turnoBaseId || 0))
            .filter((turnoId) => turnoId > 0);
        const turnosUnicos = Array.from(new Set(turnosConBase));
        const principal = objetivos[0] || { agenteId: agente.id, dia, turnoBaseId: 0 };
        const turnoBaseIdInicial = principal.turnoBaseId || (turnosUnicos.length === 1 ? turnosUnicos[0] : null);
        this.modalSobretiempoRapido = {
            agenteId: principal.agenteId,
            agenteNombre: `${agente.nombre} ${agente.apellido || ''}`.trim(),
            anio: this.selectedYear,
            mes: this.selectedMonth,
            dia: principal.dia,
            turnoBaseId: turnoBaseIdInicial,
            claseSobretiempo: '100',
            horaInicio: '',
            horaFin: '',
        };
        this.mostrandoModalSobretiempoRapido = true;
    }

    get turnosBaseSobretiempoRapidoDisponibles(): Turno[] {
        const turnosDefault = this.getTurnosPorModulo(DEFAULT_CALENDAR_MODULE)
            .filter((turno) => String(turno.codigo || '').trim().toUpperCase() !== 'V');
        if (turnosDefault.length) {
            return turnosDefault;
        }
        return this.turnos
            .filter((turno) => (turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) === DEFAULT_CALENDAR_MODULE)
            .filter((turno) => String(turno.codigo || '').trim().toUpperCase() !== 'V')
            .sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
    }

    get requiereTurnoBaseSobretiempoRapido(): boolean {
        if (!this.objetivosSobretiempoRapido.length) {
            return !this.modalSobretiempoRapido.turnoBaseId;
        }
        return this.objetivosSobretiempoRapido.some((item) => !item.turnoBaseId);
    }

    get puedeSeleccionarClaseSobretiempoRapido(): boolean {
        return !this.requiereTurnoBaseSobretiempoRapido || !!this.modalSobretiempoRapido.turnoBaseId;
    }

    cerrarModalSobretiempoRapido(): void {
        if (this.guardandoModalSobretiempoRapido) {
            return;
        }
        this.mostrandoModalSobretiempoRapido = false;
        this.objetivosSobretiempoRapido = [];
    }

    getTurnoBaseSobretiempoRapido(): string {
        const turno = this.turnosPorId[this.modalSobretiempoRapido.turnoBaseId || 0]
            || this.turnos.find((t) => t.id === this.modalSobretiempoRapido.turnoBaseId);
        if (!turno) {
            return '—';
        }
        const inicio = this.extraerHoraCorta(turno.hora_inicio);
        const fin = this.extraerHoraCorta(turno.hora_fin);
        return `${this.getCodigoTurnoVisual(turno.codigo) || '—'} (${inicio || '--:--'} - ${fin || '--:--'})`;
    }

    async guardarModalSobretiempoRapido(): Promise<void> {
        const objetivos = this.objetivosSobretiempoRapido.length
            ? this.objetivosSobretiempoRapido
            : [{
                agenteId: this.modalSobretiempoRapido.agenteId || 0,
                dia: this.modalSobretiempoRapido.dia,
                turnoBaseId: this.modalSobretiempoRapido.turnoBaseId || 0,
            }];
        if (!objetivos.length || !objetivos[0].agenteId) {
            return;
        }
        if (!this.puedeSeleccionarClaseSobretiempoRapido) {
            alert('Primero seleccione el turno base del calendario de turnos.');
            return;
        }
        const clase = this.modalSobretiempoRapido.claseSobretiempo;
        const usaParcial50 = clase === '50';
        if (usaParcial50 && (!this.modalSobretiempoRapido.horaInicio || !this.modalSobretiempoRapido.horaFin)) {
            alert('Debe completar hora de inicio y fin para registrar sobretiempo.');
            return;
        }
        const turnoBaseSeleccionado = Number(this.modalSobretiempoRapido.turnoBaseId || 0);
        const objetivosSinTurno = objetivos.filter((objetivo) => !objetivo.turnoBaseId);
        if (objetivosSinTurno.length && !turnoBaseSeleccionado) {
            alert('Seleccione un turno base para los días que no tienen turno en el calendario de turnos.');
            return;
        }
        this.guardandoModalSobretiempoRapido = true;
        try {
            if (objetivosSinTurno.length && turnoBaseSeleccionado) {
                const payloadTurnoBase = objetivosSinTurno.map((objetivo) => ({
                    agente_id: objetivo.agenteId,
                    anio: this.modalSobretiempoRapido.anio,
                    mes: this.modalSobretiempoRapido.mes,
                    dia: objetivo.dia,
                    turno_id: turnoBaseSeleccionado,
                    modulo_calendario: DEFAULT_CALENDAR_MODULE,
                }));
                const responseTurnoBase = await this.bulkAsignarSinLimite(payloadTurnoBase);
                const erroresTurnoBase = this.getErroresBulk(responseTurnoBase);
                if (erroresTurnoBase.length) {
                    alert('No se pudo asignar el turno base en todas las celdas seleccionadas.');
                    this.cargarAsignaciones();
                    return;
                }
            }

            let objetivosSinHorario = 0;
            for (const objetivo of objetivos) {
                const turnoBaseObjetivo = Number(objetivo.turnoBaseId || turnoBaseSeleccionado || 0);
                const turno = this.turnosPorId[turnoBaseObjetivo]
                    || this.turnos.find((t) => t.id === turnoBaseObjetivo);
                const horaInicio = usaParcial50
                    ? this.modalSobretiempoRapido.horaInicio
                    : this.extraerHoraCorta(turno?.hora_inicio);
                const horaFin = usaParcial50
                    ? this.modalSobretiempoRapido.horaFin
                    : this.extraerHoraCorta(turno?.hora_fin);
                if (!horaInicio || !horaFin) {
                    objetivosSinHorario += 1;
                    continue;
                }
                await firstValueFrom(
                    this.asignacionesService.asignarSobretiempo(
                        objetivo.agenteId,
                        this.modalSobretiempoRapido.anio,
                        this.modalSobretiempoRapido.mes,
                        objetivo.dia,
                        horaInicio,
                        horaFin,
                        null,
                        clase,
                    ),
                );
            }
            if (objetivosSinHorario > 0) {
                alert(`No se pudo registrar sobretiempo en ${objetivosSinHorario} celda(s) por falta de horario en el turno base.`);
            }
            this.mostrandoModalSobretiempoRapido = false;
            this.objetivosSobretiempoRapido = [];
            this.celdasSeleccionadasTurnos.clear();
            this.cargarAsignaciones();
        } catch {
            alert('No se pudo guardar el sobretiempo del día seleccionado.');
            this.cargarAsignaciones();
        } finally {
            this.guardandoModalSobretiempoRapido = false;
        }
    }

    private async eliminarSeleccionSobretiempos(): Promise<void> {
        if (!this.celdasSeleccionadasTurnos.size) {
            return;
        }
        const [primerKey] = Array.from(this.celdasSeleccionadasTurnos);
        const [agenteIdStr, diaStr] = (primerKey || '').split('-');
        const fallbackAgenteId = Number(agenteIdStr);
        const fallbackDia = Number(diaStr);
        if (!Number.isFinite(fallbackAgenteId) || !Number.isFinite(fallbackDia)) {
            return;
        }
        const objetivos = this.getObjetivosSeleccionados(fallbackAgenteId, fallbackDia);
        const confirmado = confirm(
            objetivos.length > 1
                ? `Se eliminará sobretiempo en ${objetivos.length} celdas seleccionadas. ¿Desea continuar?`
                : 'Se eliminará el sobretiempo de la celda seleccionada. ¿Desea continuar?',
        );
        if (!confirmado) {
            return;
        }
        const payload = objetivos.map((obj) => ({
            agente_id: obj.agenteId,
            anio: this.selectedYear,
            mes: this.selectedMonth,
            dia: obj.dia,
            turno_id: null,
            modulo_calendario: 'sobretiempos' as CalendarModule,
        }));
        try {
            const response = await this.bulkAsignarSinLimite(payload);
            const errores = this.getErroresBulk(response);
            this.celdasSeleccionadasTurnos.clear();
            this.objetivosSeleccionSnapshot = [];
            this.esperandoAperturaModalSeleccion = false;
            this.ultimaCeldaSeleccionManual = null;
            this.cargarAsignaciones();
            if (errores.length) {
                alert(`Se eliminó parcialmente. Fallaron ${errores.length} celdas.`);
            }
        } catch {
            alert('No se pudo eliminar sobretiempo en la selección.');
            this.cargarAsignaciones();
        }
    }

    private async eliminarSeleccionDias(): Promise<void> {
        if (!this.celdasSeleccionadasTurnos.size) {
            return;
        }
        const [primerKey] = Array.from(this.celdasSeleccionadasTurnos);
        const [agenteIdStr, diaStr] = (primerKey || '').split('-');
        const fallbackAgenteId = Number(agenteIdStr);
        const fallbackDia = Number(diaStr);
        if (!Number.isFinite(fallbackAgenteId) || !Number.isFinite(fallbackDia)) {
            return;
        }
        const objetivos = this.getObjetivosSeleccionados(fallbackAgenteId, fallbackDia);
        const confirmado = confirm(
            objetivos.length > 1
                ? `Se limpiarán completamente ${objetivos.length} días seleccionados (todos los módulos). ¿Desea continuar?`
                : 'Se limpiará completamente el día seleccionado (todos los módulos). ¿Desea continuar?',
        );
        if (!confirmado) {
            return;
        }
        try {
            let errores = 0;
            for (const obj of objetivos) {
                try {
                    await firstValueFrom(this.asignacionesService.eliminarDiaTodosCalendarios(
                        obj.agenteId,
                        this.selectedYear,
                        this.selectedMonth,
                        obj.dia,
                    ));
                } catch {
                    errores += 1;
                }
            }
            this.celdasSeleccionadasTurnos.clear();
            this.objetivosSeleccionSnapshot = [];
            this.esperandoAperturaModalSeleccion = false;
            this.ultimaCeldaSeleccionManual = null;
            this.cargarAsignaciones();
            if (errores > 0) {
                alert(`Se limpió parcialmente. Fallaron ${errores} celdas.`);
            }
        } catch {
            alert('No se pudo eliminar la selección de días.');
            this.cargarAsignaciones();
        }
    }

    @HostListener('window:keydown', ['$event'])
    onKeyDownAtajos(event: KeyboardEvent): void {
        const key = (event.key || '').toLowerCase();
        if (key !== 'delete' && key !== 'backspace') {
            return;
        }
        if (!this.celdasSeleccionadasTurnos.size) {
            return;
        }
        event.preventDefault();
        if (this.activeModule === 'sobretiempos') {
            void this.eliminarSeleccionSobretiempos();
            return;
        }
        if (this.activeModule === 'subsistencias') {
            return;
        }
        void this.eliminarSeleccionDias();
    }

    cerrarModalDia(): void {
        if (this.guardandoModalDia) {
            return;
        }
        this.objetivosSeleccionSnapshot = [];
        this.mostrandoModalDia = false;
    }

    get operadoresCambioDisponibles(): Agente[] {
        if (!this.modalDia.agenteId) {
            return [];
        }
        return this.getOperadoresCambioDisponiblesPara(
            this.modalDia.agenteId,
            this.modalDia.dia,
            this.modalDia.mes,
            this.getModuloEdicionModalDia(),
        );
    }

    private getTurnoIdPorModulo(agenteId: number, anio: number, mes: number, dia: number, modulo: CalendarModule): number | null {
        const key = `${agenteId}-${anio}-${mes}-${dia}`;
        if (modulo === 'vacaciones') {
            return this.asignacionesVacaciones[key] ?? null;
        }
        if (modulo === DEFAULT_CALENDAR_MODULE) {
            if (this.esSupervisorAgente(agenteId)) {
                const supervisorTurno = this.asignacionesPorModulo.supervisores?.[key]
                    ?? this.asignacionesObjPorModulo.supervisores?.[key]?.turno_id
                    ?? this.asignacionesModulosSecundariosPorDia[key]?.find((item) => item.modulo === 'supervisores')?.turnoId
                    ?? null;
                if (supervisorTurno != null && supervisorTurno !== 0) {
                    return supervisorTurno;
                }
            }
            const value = this.asignacionesPorModulo[DEFAULT_CALENDAR_MODULE]?.[key]
                ?? this.asignacionesDefault[key]
                ?? this.asignaciones[key];
            return value == null || value === 0 ? null : value;
        }
        const mapaModulo = this.asignacionesPorModulo[modulo];
        if (mapaModulo) {
            const value = mapaModulo[key];
            return value == null || value === 0 ? null : value;
        }
        if (this.activeModule === modulo) {
            const value = this.asignaciones[key];
            return value == null || value === 0 ? null : value;
        }
        const secundarios = this.asignacionesModulosSecundariosPorDia[key] || [];
        const registro = secundarios.find((item) => item.modulo === modulo);
        return registro?.turnoId ?? null;
    }

    private getOperadoresCambioDisponiblesPara(
        solicitanteId: number,
        dia: number,
        mesRef: number = this.selectedMonth,
        moduloObjetivo: CalendarModule = this.activeModule,
    ): Agente[] {
        if (!this.esAgenteActivo(solicitanteId)) {
            return [];
        }
        if (this.tieneVacacionesEnDia(solicitanteId, this.selectedYear, mesRef, dia)) {
            return [];
        }
        return this.agentes.filter((receptor) => {
            if (receptor.id === solicitanteId) return false;
            if (!this.esAgenteActivo(receptor.id)) return false;
            if (moduloObjetivo === 'supervisores' && !this.esSupervisorAgente(receptor.id)) return false;
            if (this.tieneVacacionesEnDia(receptor.id, this.selectedYear, mesRef, dia)) return false;
            const turnoIdReceptor = this.getTurnoIdPorModulo(receptor.id, this.selectedYear, mesRef, dia, moduloObjetivo);
            if (!turnoIdReceptor) return false;
            return true;
        });
    }

    get puedeAplicarCambioDirecto(): boolean {
        return this.modalDia.turnoId != null && this.modalDia.turnoId !== 0;
    }

    getTurnoCambioEmpresaSolicitante(): string {
        if (!this.modalDia.agenteId) return '—';
        const turnoId = this.getTurnoIdPorModulo(
            this.modalDia.agenteId,
            this.modalDia.anio,
            this.modalDia.mes,
            this.modalDia.dia,
            this.getModuloEdicionModalDia(),
        );
        return this.getTurnoCodigoDisplay(turnoId) || '—';
    }

    getTurnoCambioEmpresaReceptor(): string {
        if (!this.modalDia.agenteCambioId) return '—';
        const turnoId = this.getTurnoIdPorModulo(
            this.modalDia.agenteCambioId,
            this.modalDia.anio,
            this.modalDia.mes,
            this.modalDia.dia,
            this.getModuloEdicionModalDia(),
        );
        return this.getTurnoCodigoDisplay(turnoId) || '—';
    }

    private extraerHoraCorta(valor: string | null | undefined): string {
        const text = String(valor || '').trim();
        if (!text) return '';
        return text.length >= 5 ? text.substring(0, 5) : text;
    }

    getNombreOperadorCambioEmpresa(): string {
        if (!this.modalDia.agenteCambioId) return '';
        const operador = this.agentes.find((o) => o.id === this.modalDia.agenteCambioId);
        return operador ? `${operador.nombre} ${operador.apellido || ''}`.trim() : '';
    }

    async eliminarDiaEnTodosCalendarios(): Promise<void> {
        if (!this.modalDia.agenteId) return;
        if (!confirm('¿Eliminar este día del operador en todos los calendarios?')) {
            return;
        }
        this.guardandoModalDia = true;
        try {
            const objetivos = this.objetivosSeleccionSnapshot.length
                ? this.objetivosSeleccionSnapshot
                : [{ agenteId: this.modalDia.agenteId, dia: this.modalDia.dia }];

            for (const objetivo of objetivos) {
                await firstValueFrom(this.asignacionesService.eliminarDiaTodosCalendarios(
                    objetivo.agenteId,
                    this.modalDia.anio,
                    this.modalDia.mes,
                    objetivo.dia,
                ));
                const key = `${objetivo.agenteId}-${this.modalDia.anio}-${this.modalDia.mes}-${objetivo.dia}`;
                delete this.asignaciones[key];
                delete this.asignacionesObj[key];
                delete this.asignacionesDefault[key];
                delete this.asignacionesObjDefault[key];
                delete this.asignacionesVacaciones[key];
                delete this.sobretiempoMarcadores[key];
                delete this.sobretiempoRegistrosPorDia[key];
                delete this.codigosModulosSecundariosPorDia[key];
                delete this.asignacionesModulosSecundariosPorDia[key];
            }
            this.celdasSeleccionadasTurnos.clear();
            this.objetivosSeleccionSnapshot = [];
            this.mostrandoModalDia = false;
            this.cargarAsignaciones();
            alert(objetivos.length > 1
                ? `Se eliminaron ${objetivos.length} días en todos los calendarios.`
                : 'Día eliminado en todos los calendarios.');
        } catch {
            alert('No se pudo eliminar el día en todos los calendarios.');
            this.celdasSeleccionadasTurnos.clear();
            this.objetivosSeleccionSnapshot = [];
            this.cargarAsignaciones();
        } finally {
            this.guardandoModalDia = false;
        }
    }

    get modulosEditablesModalDia(): Array<{ modulo: CalendarModule; label: string; turnoId: number | null; codigo: string }> {
        if (!this.modalDia.agenteId) {
            return [];
        }
        if (this.esModalSupervisor) {
            const turnoIdSupervisor = this.getTurnoIdPorModulo(
                this.modalDia.agenteId,
                this.modalDia.anio,
                this.modalDia.mes,
                this.modalDia.dia,
                'supervisores',
            );
            return [{
                modulo: 'supervisores',
                label: 'Supervisores',
                turnoId: turnoIdSupervisor,
                codigo: this.getTurnoCodigoDisplay(turnoIdSupervisor),
            }];
        }
        if (this.activeModule === DEFAULT_CALENDAR_MODULE && this.esSupervisorAgente(this.modalDia.agenteId)) {
            const turnoIdSupervisor = this.getTurnoIdPorModulo(
                this.modalDia.agenteId,
                this.modalDia.anio,
                this.modalDia.mes,
                this.modalDia.dia,
                'supervisores',
            );
            return [{
                modulo: 'supervisores',
                label: 'Supervisores',
                turnoId: turnoIdSupervisor,
                codigo: this.getTurnoCodigoDisplay(turnoIdSupervisor, 'supervisores') || this.getTurnoCodigoDisplay(turnoIdSupervisor),
            }];
        }
        if (this.activeModule !== DEFAULT_CALENDAR_MODULE) {
            const lista: Array<{ modulo: CalendarModule; label: string; turnoId: number | null; codigo: string }> = [{
                modulo: this.activeModule,
                label: this.calendarModules.find((m) => m.key === this.activeModule)?.label || this.activeModule,
                turnoId: this.modalDia.turnoId,
                codigo: this.getTurnoCodigoDisplay(this.modalDia.turnoId),
            }];
            if (this.esSupervisorAgente(this.modalDia.agenteId) && this.activeModule !== 'supervisores') {
                const turnoIdSupervisor = this.getTurnoIdPorModulo(
                    this.modalDia.agenteId,
                    this.modalDia.anio,
                    this.modalDia.mes,
                    this.modalDia.dia,
                    'supervisores',
                );
                lista.push({
                    modulo: 'supervisores',
                    label: 'Supervisores',
                    turnoId: turnoIdSupervisor,
                    codigo: this.getTurnoCodigoDisplay(turnoIdSupervisor),
                });
            }
            return lista;
        }
        const key = `${this.modalDia.agenteId}-${this.modalDia.anio}-${this.modalDia.mes}-${this.modalDia.dia}`;
        const baseTurnoId = this.asignacionesDefault[key] ?? this.asignaciones[key] ?? null;
        const lista: Array<{ modulo: CalendarModule; label: string; turnoId: number | null; codigo: string }> = [{
            modulo: DEFAULT_CALENDAR_MODULE,
            label: this.calendarModules.find((m) => m.key === DEFAULT_CALENDAR_MODULE)?.label || DEFAULT_CALENDAR_MODULE,
            turnoId: baseTurnoId,
            codigo: this.getTurnoCodigoDisplay(baseTurnoId),
        }];
        if (this.esSupervisorAgente(this.modalDia.agenteId)) {
            const turnoIdSupervisor = this.getTurnoIdPorModulo(
                this.modalDia.agenteId,
                this.modalDia.anio,
                this.modalDia.mes,
                this.modalDia.dia,
                'supervisores',
            );
            lista.push({
                modulo: 'supervisores',
                label: 'Supervisores',
                turnoId: turnoIdSupervisor,
                codigo: this.getTurnoCodigoDisplay(turnoIdSupervisor),
            });
        }
        const secundarios = this.asignacionesModulosSecundariosPorDia[key] || [];
        for (const item of secundarios) {
            if (lista.some((x) => x.modulo === item.modulo)) continue;
            lista.push({
                modulo: item.modulo,
                label: this.calendarModules.find((m) => m.key === item.modulo)?.label || item.modulo,
                turnoId: item.turnoId,
                codigo: this.getTurnoCodigoDisplay(item.turnoId),
            });
        }
        return lista;
    }

    onCambioModuloEdicionModal(): void {
        const seleccionado = this.modulosEditablesModalDia.find((m) => m.modulo === this.modalDia.moduloEdicion);
        if (seleccionado) {
            this.modalDia.turnoId = seleccionado.turnoId;
        }
        this.cargarTurnosCatalogo();
    }

    private getModuloEdicionModalDia(): CalendarModule {
        if (this.esModalSupervisor) {
            return 'supervisores';
        }
        if (this.activeModule === DEFAULT_CALENDAR_MODULE || this.activeModule === 'vacaciones') {
            return this.modalDia.moduloEdicion || DEFAULT_CALENDAR_MODULE;
        }
        return this.activeModule;
    }

    get turnosModalDisponibles(): Turno[] {
        if (this.modalDia.modoAsignacionExtra === 'sobretiempo') {
            const turnosSobretiempo = [
                ...this.getTurnosPorModulo('sobretiempos'),
                ...this.turnos.filter((t) => t.modulo_calendario === 'sobretiempos' && t.codigo !== 'V'),
            ].filter((turno, idx, arr) => arr.findIndex((x) => x.id === turno.id) === idx);
            return turnosSobretiempo.length
                ? turnosSobretiempo
                : this.turnos.filter((t) => t.modulo_calendario === 'sobretiempos' && t.codigo !== 'V');
        }
        const moduloObjetivo = this.getModuloEdicionModalDia();
        const turnosModulo = this.getTurnosPorModulo(moduloObjetivo);
        const base = (turnosModulo.length ? turnosModulo : this.turnos.filter((t) => t.codigo !== 'V'));
        return base;
    }

    get esModalSupervisor(): boolean {
        return this.activeModule === 'supervisores' && !!this.modalDia.agenteId && this.esSupervisorAgente(this.modalDia.agenteId);
    }

    private mostrarAdvertenciaReglaFlexible(
        objetivos: Array<{ agenteId: number; dia: number }>,
        moduloObjetivo: CalendarModule,
        anio: number,
        mes: number,
        turnoId: number | null,
    ): void {
        if (!turnoId || moduloObjetivo !== DEFAULT_CALENDAR_MODULE) {
            return;
        }
        const turno = this.turnosPorId[turnoId] || this.turnos.find((t) => t.id === turnoId);
        if (!turno) {
            return;
        }
        const claseTurno = this.claseTurnoDeCatalogo(turno);
        let fueraClase = 0;
        let enDescanso = 0;

        for (const obj of objetivos) {
            const fecha = new Date(anio, mes - 1, obj.dia);
            const regla = this.getReglaActivaPorModulo(obj.agenteId, fecha, moduloObjetivo);
            if (!regla) continue;
            if (claseTurno && claseTurno !== regla.clase_turno) {
                fueraClase++;
            }
            const fechaAncla = this.getFechaAnclaCiclo(regla);
            if (!this.esDiaLaboralPorClase(fecha, regla.clase_turno, fechaAncla)) {
                enDescanso++;
            }
        }

        if (!fueraClase && !enDescanso) {
            return;
        }

        const partes: string[] = [];
        if (fueraClase) partes.push(`${fueraClase} día(s) fuera de clase`);
        if (enDescanso) partes.push(`${enDescanso} día(s) de descanso`);
        alert(`Advertencia 4-2/5-2: ${partes.join(' y ')}. Se guardará igualmente.`);
    }

    async guardarModalDia(): Promise<void> {
        if (this.esModuloSoloVisualizacion) {
            alert('En este módulo solo se permite visualización de métricas.');
            return;
        }
        if (!this.modalDia.agenteId) {
            return;
        }

        if (
            this.modalDia.solicitarCambioTurno &&
            (this.modalDia.tipoCambioTurno === 'operador' || this.modalDia.tipoCambioTurno === 'empresa') &&
            !this.modalDia.agenteCambioId
        ) {
            alert('Seleccione el operador con quien se realizará el cambio de turno.');
            return;
        }

        if (this.modalDia.solicitarCambioTurno && !this.puedeAplicarCambioDirecto) {
            alert('Para aplicar cambio de turno directo primero debe existir un turno asignado en ese día.');
            return;
        }

        if (this.modalDia.solicitarCambioTurno) {
            const objetivosSeleccion = this.objetivosSeleccionSnapshot.length
                ? this.objetivosSeleccionSnapshot
                : this.getObjetivosSeleccionados(this.modalDia.agenteId, this.modalDia.dia);
            if (objetivosSeleccion.length > 1) {
                alert('Error de operación');
                return;
            }
        }

        if (this.activeModule === 'sobretiempos') {
            if (this.tieneVacacionesEnDia(this.modalDia.agenteId, this.modalDia.anio, this.modalDia.mes, this.modalDia.dia)) {
                alert('Acción inválida');
                return;
            }
            if (!this.modalDia.horaInicio && !this.modalDia.horaFin) {
                this.guardandoModalDia = true;
                try {
                    await firstValueFrom(
                        this.asignacionesService.asignarTurno(
                            this.modalDia.agenteId,
                            this.modalDia.anio,
                            this.modalDia.mes,
                            this.modalDia.dia,
                            null,
                            this.activeModule,
                        ),
                    );
                    this.mostrandoModalDia = false;
                    this.cargarAsignaciones();
                } catch {
                    alert('No se pudo eliminar el registro de sobretiempos.');
                } finally {
                    this.guardandoModalDia = false;
                }
                return;
            }

            if (!this.modalDia.horaInicio || !this.modalDia.horaFin) {
                alert('Ingrese hora de inicio y fin para registrar sobretiempos.');
                return;
            }

            this.guardandoModalDia = true;
            try {
                const response = await firstValueFrom(
                    this.asignacionesService.asignarSobretiempo(
                        this.modalDia.agenteId,
                        this.modalDia.anio,
                        this.modalDia.mes,
                        this.modalDia.dia,
                        this.modalDia.horaInicio,
                        this.modalDia.horaFin,
                    ),
                );
                const key = `${this.modalDia.agenteId}-${this.modalDia.anio}-${this.modalDia.mes}-${this.modalDia.dia}`;
                if (response?.registro) {
                    this.asignacionesObj[key] = response.registro;
                }
                this.mostrandoModalDia = false;
                this.cargarAsignaciones();
            } catch {
                alert('No se pudo guardar el sobretiempo del día seleccionado.');
                this.cargarAsignaciones();
            } finally {
                this.guardandoModalDia = false;
            }
            return;
        }

        this.guardandoModalDia = true;
        const { agenteId, anio, mes, dia, turnoId } = this.modalDia;
        const moduloObjetivo = this.getModuloEdicionModalDia();
        const key = `${agenteId}-${anio}-${mes}-${dia}`;
        const valorAnterior = this.asignaciones[key] ?? null;

        try {
            if (this.modalDia.solicitarCambioTurno && this.modalDia.agenteCambioId) {
                const solicitanteVacaciones = this.tieneVacacionesEnDia(agenteId, anio, mes, dia);
                const receptorVacaciones = this.tieneVacacionesEnDia(this.modalDia.agenteCambioId, anio, mes, dia);
                if (solicitanteVacaciones || receptorVacaciones) {
                    alert('No se puede aplicar cambio de turno cuando existe asignación activa en vacaciones.');
                    return;
                }
                if (moduloObjetivo === 'supervisores') {
                    const solicitanteSupervisor = this.esSupervisorAgente(agenteId);
                    const receptorSupervisor = this.esSupervisorAgente(this.modalDia.agenteCambioId);
                    if (!solicitanteSupervisor || !receptorSupervisor) {
                        alert('En supervisores, el cambio de turno solo se permite entre supervisores.');
                        return;
                    }
                }
            }

            if (this.modalDia.solicitarCambioTurno && this.modalDia.tipoCambioTurno === 'operador' && this.modalDia.agenteCambioId) {
                this.registrarAnimacionPendiente([
                    `${agenteId}-${anio}-${mes}-${dia}`,
                    `${this.modalDia.agenteCambioId}-${anio}-${mes}-${dia}`,
                ], anio, mes);
                await firstValueFrom(
                    this.cambiosTurnoService.intercambioDirecto({
                        solicitante_id: agenteId,
                        receptor_id: this.modalDia.agenteCambioId,
                        anio,
                        mes,
                        dia,
                        modulo_calendario: moduloObjetivo,
                        tipo_cambio: 'operador',
                    }),
                );
                this.mostrandoModalDia = false;
                this.cargarAsignaciones();
                alert('Intercambio de turno aplicado correctamente.');
                return;
            }

            if (
                !this.modalDia.solicitarCambioTurno &&
                this.modalDia.modoAsignacionExtra === 'sobretiempo'
            ) {
                const claseSeleccionada = this.modalDia.claseSobretiempo;
                const usaParcial50 = claseSeleccionada === '50';
                const objetivosSeleccion = this.objetivosSeleccionSnapshot.length
                    ? this.objetivosSeleccionSnapshot
                    : this.getObjetivosSeleccionados(agenteId, dia);
                const objetivos = objetivosSeleccion.length ? objetivosSeleccion : [{ agenteId, dia }];
                if (usaParcial50 && (!this.modalDia.horaInicio || !this.modalDia.horaFin)) {
                    alert('Para suplementarias parciales (50%) debe ingresar hora inicio y hora fin.');
                    return;
                }
                const conVacaciones = objetivos.some((obj) =>
                    this.tieneVacacionesEnDia(obj.agenteId, anio, mes, obj.dia),
                );
                if (conVacaciones) {
                    alert('Acción inválida');
                    return;
                }
                const objetivosSinTurnoHorario: Array<{ agenteId: number; dia: number }> = [];
                for (const obj of objetivos) {
                    const turnoObjetivo = this.getTurnoIdPorModulo(obj.agenteId, anio, mes, obj.dia, moduloObjetivo) ?? turnoId;
                    const turno = this.turnosPorId[turnoObjetivo || 0] || this.turnos.find((t) => t.id === turnoObjetivo);
                    if (!usaParcial50 && (!turno?.hora_inicio || !turno?.hora_fin)) {
                        objetivosSinTurnoHorario.push(obj);
                        continue;
                    }
                    const horaInicioSt = usaParcial50
                        ? this.modalDia.horaInicio
                        : this.extraerHoraCorta(turno.hora_inicio);
                    const horaFinSt = usaParcial50
                        ? this.modalDia.horaFin
                        : this.extraerHoraCorta(turno.hora_fin);
                    await firstValueFrom(
                        this.asignacionesService.asignarSobretiempo(
                            obj.agenteId,
                            anio,
                            mes,
                            obj.dia,
                            horaInicioSt,
                            horaFinSt,
                            null,
                            claseSeleccionada,
                        ),
                    );
                }
                if (objetivosSinTurnoHorario.length) {
                    const muestra = objetivosSinTurnoHorario
                        .slice(0, 4)
                        .map((o) => `${o.agenteId}/${o.dia}`)
                        .join(', ');
                    alert(`No se pudo habilitar sobretiempo en ${objetivosSinTurnoHorario.length} celda(s) porque no tienen turno con horario. Puede usar clase 50% ingresando horas manuales. (${muestra})`);
                    return;
                }
                this.mostrandoModalDia = false;
                this.cargarAsignaciones();
                alert('Sobretiempo habilitado a partir del turno seleccionado.');
                return;
            }

            if (this.modalDia.solicitarCambioTurno && this.modalDia.tipoCambioTurno === 'empresa') {
                await firstValueFrom(
                    this.cambiosTurnoService.intercambioDirecto({
                        solicitante_id: agenteId,
                        receptor_id: this.modalDia.agenteCambioId!,
                        anio,
                        mes,
                        dia,
                        modulo_calendario: moduloObjetivo,
                        tipo_cambio: 'empresa',
                    }),
                );
                this.mostrandoModalDia = false;
                this.cargarAsignaciones();
                alert('Cambio por empresa aplicado correctamente.');
                return;
            }

            const objetivosSeleccion = this.objetivosSeleccionSnapshot.length
                ? this.objetivosSeleccionSnapshot
                : this.getObjetivosSeleccionados(agenteId, dia);
            const objetivos = objetivosSeleccion;

            if (moduloObjetivo !== 'vacaciones') {
                const conVacaciones = objetivos.some((obj) =>
                    this.tieneVacacionesEnDia(obj.agenteId, anio, mes, obj.dia),
                );
                if (conVacaciones) {
                    alert('Acción inválida');
                    return;
                }
            }

            if (
                turnoId != null &&
                this.excedeLimiteBicolorEnObjetivos(objetivos, anio, mes, [moduloObjetivo])
            ) {
                alert('Máximo 2 turnos por celda (bicolor). Limpie una asignación antes de agregar otra.');
                return;
            }

            this.mostrarAdvertenciaReglaFlexible(objetivos, moduloObjetivo, anio, mes, turnoId);
            if (this.activeModule === 'vacaciones') {
                if (valorAnterior && turnoId == null) {
                    const okRevocar = confirm(
                        objetivos.length > 1
                            ? 'Se revocará vacaciones en los días seleccionados. ¿Desea continuar?'
                            : 'Se revocará el turno de vacaciones de este día. ¿Desea continuar?',
                    );
                    if (!okRevocar) {
                        return;
                    }
                }
                if (valorAnterior && turnoId != null && turnoId !== valorAnterior) {
                    const okCambiar = confirm(
                        objetivos.length > 1
                            ? 'Se reemplazará el turno de vacaciones en los días seleccionados. ¿Desea continuar?'
                            : 'Se reemplazará el turno actual de vacaciones. ¿Desea continuar?',
                    );
                    if (!okCambiar) {
                        return;
                    }
                }
                if (turnoId != null) {
                    const modulosNoVacaciones = this.calendarModules
                        .map((m) => m.key)
                        .filter((m) => m !== 'vacaciones') as CalendarModule[];
                    const modulosAResetear: Array<{
                        agente_id: number;
                        anio: number;
                        mes: number;
                        dia: number;
                        turno_id: null;
                        modulo_calendario: CalendarModule;
                    }> = [];
                    for (const obj of objetivos) {
                        for (const modulo of modulosNoVacaciones) {
                            modulosAResetear.push({
                                agente_id: obj.agenteId,
                                anio,
                                mes,
                                dia: obj.dia,
                                turno_id: null,
                                modulo_calendario: modulo,
                            });
                        }
                    }
                    if (modulosAResetear.length) {
                        const okReemplazo = confirm(
                            objetivos.length > 1
                                ? 'Vacaciones reemplazará turnos y módulos en todos los días seleccionados. ¿Desea continuar?'
                                : 'Vacaciones reemplazará turnos y módulos asignados en este día. ¿Desea continuar?',
                        );
                        if (!okReemplazo) {
                            return;
                        }
                        const responseReset = await this.bulkAsignarSinLimite(modulosAResetear);
                        const erroresReset = this.getErroresBulk(responseReset);
                        if (erroresReset.length) {
                            const detalle = erroresReset.slice(0, 2)
                                .map((e) => `día ${e?.dia ?? '?'}: ${e?.error ?? 'error'}`)
                                .join(' | ');
                            alert(`No se pudo reemplazar vacaciones en ${erroresReset.length} registro(s): ${detalle}`);
                            this.cargarAsignaciones();
                            return;
                        }
                    }
                }
            }

            if (
                objetivos.length >= 2 || (objetivos.length === 1 && !this.modalDia.solicitarCambioTurno)
            ) {
                const keysAnimacion = objetivos.map((obj) => `${obj.agenteId}-${anio}-${mes}-${obj.dia}`);
                this.registrarAnimacionPendiente(keysAnimacion, anio, mes);
                const payload: any[] = [];
                for (const obj of objetivos) {
                    payload.push({
                        agente_id: obj.agenteId,
                        anio,
                        mes,
                        dia: obj.dia,
                        turno_id: turnoId,
                        modulo_calendario: moduloObjetivo,
                    });
                    if (
                        moduloObjetivo !== DEFAULT_CALENDAR_MODULE &&
                        moduloObjetivo !== 'supervisores' &&
                        moduloObjetivo !== 'bitacora' &&
                        moduloObjetivo !== 'servicios_en_linea' &&
                        moduloObjetivo !== 'reclamos_en_linea' &&
                        moduloObjetivo !== 'subsistencias' &&
                        turnoId != null &&
                        this.modalDia.modoAsignacionExtra === 'modulo'
                    ) {
                        payload.push({
                            agente_id: obj.agenteId,
                            anio,
                            mes,
                            dia: obj.dia,
                            turno_id: null,
                            modulo_calendario: DEFAULT_CALENDAR_MODULE,
                        });
                    }
                }
                const responseBulk = await this.bulkAsignarSinLimite(payload);
                const erroresBulk = this.getErroresBulk(responseBulk);
                const warningsBulk = this.getWarningsBulk(responseBulk);
                this.celdasSeleccionadasTurnos.clear();
                this.objetivosSeleccionSnapshot = [];
                this.mostrandoModalDia = false;
                this.cargarAsignaciones();
                this.mostrarAdvertenciasCoexistencia(warningsBulk);
                if (erroresBulk.length) {
                    const ok = payload.length - erroresBulk.length;
                    const detalle = erroresBulk.slice(0, 3)
                        .map((e) => `día ${e?.dia ?? '?'}: ${e?.error ?? 'error'}`)
                        .join(' | ');
                    alert(`Aplicado parcial: ${ok}/${payload.length}. Fallaron ${erroresBulk.length}: ${detalle}`);
                }
                return;
            }

            if (moduloObjetivo === this.activeModule) {
                this.asignaciones[key] = turnoId;
            }
            this.registrarAnimacionPendiente([key], anio, mes);

            const response = await firstValueFrom(
                this.asignacionesService.asignarTurno(
                    agenteId,
                    anio,
                    mes,
                    dia,
                    turnoId,
                    moduloObjetivo,
                ),
            );
            if ((response as any)?.warning) {
                this.mostrarAdvertenciasCoexistencia([String((response as any).warning)]);
            }

            if (turnoId == null) {
                delete this.asignacionesObj[key];
            } else {
                const registro = (response as any)?.registro;
                if (registro) {
                    this.asignacionesObj[key] = registro;
                }
            }

            this.mostrandoModalDia = false;
            this.objetivosSeleccionSnapshot = [];
            this.cargarAsignaciones();
        } catch (err: any) {
            if (moduloObjetivo === this.activeModule) {
                this.asignaciones[key] = valorAnterior;
            }
            const detalle = err?.error?.detail || err?.message || 'No se pudo guardar el cambio del día seleccionado.';
            alert(String(detalle));
            this.cargarAsignaciones();
        } finally {
            this.guardandoModalDia = false;
        }
    }

    asignarTurno(
        agente_id: number,
        anio: number,
        mes: number,
        dia: number,
        turnoId: number | null,
    ): void {
        const key = `${agente_id}-${anio}-${mes}-${dia}`;
        const valorAnterior = this.asignaciones[key] ?? null;
        this.asignaciones[key] = turnoId;
        this.registrarAnimacionPendiente([key], anio, mes);
        this.asignacionesService
            .asignarTurno(agente_id, anio, mes, dia, turnoId, this.activeModule)
            .subscribe((response: any) => {
                if (turnoId == null) {
                    delete this.asignacionesObj[key];
                    return;
                }

                const registro = response?.registro;
                if (registro) {
                    this.asignacionesObj[key] = registro;
                }
            }, (err) => {
                this.asignaciones[key] = valorAnterior;
                alert('No se pudo guardar el cambio del día seleccionado.');
                this.cargarAsignaciones();
            });
    }

    getHorasMensualesCelda(agente_id: number, anio: number, mes: number, dia: number): any | null {
        const key = `${agente_id}-${anio}-${mes}-${dia}`;
        const asigSupervisor = (this.activeModule === DEFAULT_CALENDAR_MODULE && this.esSupervisorAgente(agente_id))
            ? (this.asignacionesObjPorModulo.supervisores?.[key] ?? null)
            : null;
        const asigActiva = this.asignacionesObj[key] ?? null;
        const asigDefault = this.asignacionesObjDefault[key] ?? null;
        const asig = (asigSupervisor?.es_cambio_turno ? asigSupervisor : null)
            ?? (asigActiva?.es_cambio_turno ? asigActiva : null)
            ?? (asigDefault?.es_cambio_turno ? asigDefault : null)
            ?? asigSupervisor
            ?? asigActiva
            ?? asigDefault;
        if (!asig || !asig.turno_id) {
            return null;
        }

        const existeEnTurnosActivos = this.turnos.some((turno) => turno.id === asig.turno_id);
        if (asig.es_cambio_turno || !existeEnTurnosActivos) {
            return asig;
        }
        return null;
    }

    getContrastText(bgHex: string): string {
        return contrastTextColor(bgHex);
    }

    getResumenTurnos(): Array<{
        turno: Turno;
        color: string;
        textColor: string;
        totalOperadoresUnicos: number;
        minDiario: number;
        advertencia: boolean;
    }> {
        const dias = this.getDaysInMonth(this.selectedMonth);
        const result: Array<{
            turno: Turno;
            color: string;
            textColor: string;
            totalOperadoresUnicos: number;
            minDiario: number;
            advertencia: boolean;
        }> = [];

        for (const turno of this.turnos) {
            const operadoresUnicos = new Set<number>();
            const conteosPorDia: number[] = [];

            for (const day of dias) {
                let count = 0;
                for (const agente of this.agentes) {
                    if (this.getTurnoIdParaConteoYResumen(agente.id, day, DEFAULT_CALENDAR_MODULE) === turno.id) {
                        operadoresUnicos.add(agente.id);
                        count++;
                    }
                }
                conteosPorDia.push(count);
            }

            if (operadoresUnicos.size === 0) continue;

            const diasActivos = conteosPorDia.filter(c => c > 0);
            const minDiario = diasActivos.length ? Math.min(...diasActivos) : 0;
            const color = this.getTurnoColor(turno.id);

            result.push({
                turno,
                color,
                textColor: contrastTextColor(color),
                totalOperadoresUnicos: operadoresUnicos.size,
                minDiario,
                advertencia: minDiario < 3,
            });
        }

        return result.sort((a, b) => a.turno.codigo.localeCompare(b.turno.codigo));
    }

    getTurnoCodigo(turnoId: number | null | undefined, modulo?: CalendarModule): string {
        if (!turnoId) return '';
        const turno = this.getTurnoPorModuloId(turnoId, modulo);
        return turno ? turno.codigo : '';
    }

    getTurnoCodigoDisplay(turnoId: number | null | undefined, modulo?: CalendarModule): string {
        return this.getCodigoTurnoVisual(this.getTurnoCodigo(turnoId, modulo));
    }

    private getModuloCodigoResumenParaAgente(modulo: CalendarModule, agenteId: number): CalendarModule {
        if (modulo === DEFAULT_CALENDAR_MODULE && this.esSupervisorAgente(agenteId)) {
            return 'supervisores';
        }
        return modulo;
    }

    getResumenTurnosGrid(): {
        codigos: string[];
        porAgente: Record<number, Record<string, number>>;
        totalPorCodigo: Record<string, number>;
        totalDiasPorAgente: Record<number, number>;
        totalCambiosPorAgente: Record<number, number>;
        totalDiasMes: number;
        totalCambiosMes: number;
    } {
        const agentes = this.getAgentesFiltrados();
        const modulo = this.getModuloResumenActivo();
        const filtroTodos = !this.filtroModuloAgentes;
        const agenteIds = agentes.map((a) => a.id).join(',');
        const asignacionesModuloLen = Object.keys(this.asignacionesPorModulo[modulo] || {}).length;
        const asignacionesObjModuloLen = Object.keys(this.asignacionesObjPorModulo[modulo] || {}).length;
        const key = [
            this.selectedYear,
            this.selectedMonth,
            modulo,
            filtroTodos ? '__todos__' : String(this.filtroModuloAgentes || ''),
            agenteIds,
            asignacionesModuloLen,
            asignacionesObjModuloLen,
            this.codigosSecundariosVersion,
            Object.keys(this.sobretiempoRegistrosPorDia).length,
        ].join('|');
        if (this.resumenTurnosCacheKey === key && this.resumenTurnosCacheData) {
            return this.resumenTurnosCacheData;
        }

        const dias = this.daysInMonthCacheado.length
            ? this.daysInMonthCacheado
            : this.getDaysInMonth(this.selectedMonth);
        const codigosSet = new Set<string>();
        const porAgente: Record<number, Record<string, number>> = {};
        const totalPorCodigo: Record<string, number> = {};
        const totalDiasPorAgente: Record<number, number> = {};
        const totalCambiosPorAgente: Record<number, number> = {};
        let totalDiasMes = 0;
        let totalCambiosMes = 0;

        for (const agente of agentes) {
            const agenteCodigo: Record<string, number> = {};
            let totalPrincipal = 0;
            let cambios = 0;
            for (const dia of dias) {
                if (modulo !== 'vacaciones' && modulo !== 'subsistencias' && this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, dia)) {
                    continue;
                }
                if (modulo === 'subsistencias') {
                    const registro = this.getSubsistenciaRegistro(agente.id, dia);
                    if (!registro) {
                        continue;
                    }
                    if (registro.subsistencia_invalida) {
                        const codigo = 'INV';
                        agenteCodigo[codigo] = (agenteCodigo[codigo] || 0) + 1;
                        totalPorCodigo[codigo] = (totalPorCodigo[codigo] || 0) + 1;
                        continue;
                    }
                    const codigo = registro.es_sobretiempo ? 'ST' : 'NOR';
                    agenteCodigo[codigo] = (agenteCodigo[codigo] || 0) + 1;
                    totalPorCodigo[codigo] = (totalPorCodigo[codigo] || 0) + 1;
                    totalPrincipal += 1;
                    const valorSubsistencia = Number(registro.subsistencia_valor || 0);
                    cambios = Number((cambios + valorSubsistencia).toFixed(2));
                    totalCambiosMes = Number((totalCambiosMes + valorSubsistencia).toFixed(2));
                    continue;
                }
                if (modulo === 'sobretiempos') {
                    const registro = this.getSobretiempoRegistro(agente.id, dia);
                    if (!registro) {
                        continue;
                    }
                    const h100 = Number(registro.horas_100 || 0);
                    const h50 = Number(registro.horas_50 || 0);
                    const h25 = Number(registro.horas_25 || 0);
                    const suma = h100 + h50 + h25;
                    const totalPonderadoDia = Number(((h100 * 2) + (h50 * 1.5) + (h25 * 1.25)).toFixed(2));

                    if (h100 > 0) {
                        agenteCodigo['100%'] = Number(((agenteCodigo['100%'] || 0) + h100).toFixed(2));
                        totalPorCodigo['100%'] = Number(((totalPorCodigo['100%'] || 0) + h100).toFixed(2));
                    }
                    if (h50 > 0) {
                        agenteCodigo['50%'] = Number(((agenteCodigo['50%'] || 0) + h50).toFixed(2));
                        totalPorCodigo['50%'] = Number(((totalPorCodigo['50%'] || 0) + h50).toFixed(2));
                    }
                    if (h25 > 0) {
                        agenteCodigo['25%'] = Number(((agenteCodigo['25%'] || 0) + h25).toFixed(2));
                        totalPorCodigo['25%'] = Number(((totalPorCodigo['25%'] || 0) + h25).toFixed(2));
                    }
                    if (suma > 0) {
                        // Total: horas ponderadas por recargo (100%=x2, 50%=x1.5, 25%=x1.25)
                        totalPrincipal = Number((totalPrincipal + totalPonderadoDia).toFixed(2));
                        // Cambios: horas reales sin ponderar, útil para contraste operativo.
                        cambios = Number((cambios + suma).toFixed(2));
                        totalCambiosMes = Number((totalCambiosMes + suma).toFixed(2));
                    }
                    continue;
                }

                const keyDia = `${agente.id}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
                const turnoId = this.getTurnoIdParaConteoYResumen(agente.id, dia, modulo);
                if (!turnoId) {
                    continue;
                }
                const moduloCodigo = this.getModuloCodigoResumenParaAgente(modulo, agente.id);
                const codigo = (
                    this.getTurnoCodigo(turnoId, moduloCodigo) ||
                    this.getTurnoCodigo(turnoId) ||
                    ''
                ).trim().toUpperCase();
                if (!codigo) {
                    continue;
                }
                if (
                    filtroTodos &&
                    modulo === DEFAULT_CALENDAR_MODULE &&
                    this.esSupervisorAgente(agente.id) &&
                    (codigo === 'O' || codigo === 'V')
                ) {
                    continue;
                }
                codigosSet.add(codigo);
                agenteCodigo[codigo] = (agenteCodigo[codigo] || 0) + 1;
                totalPorCodigo[codigo] = (totalPorCodigo[codigo] || 0) + 1;
                totalPrincipal += 1;

                const hm = modulo === DEFAULT_CALENDAR_MODULE
                    ? (this.esSupervisorAgente(agente.id)
                        ? (this.asignacionesObjPorModulo.supervisores?.[keyDia] ?? this.asignacionesObjDefault[keyDia] ?? this.asignacionesObj[keyDia] ?? null)
                        : (this.asignacionesObjDefault[keyDia] ?? this.asignacionesObj[keyDia] ?? null))
                    : (this.asignacionesObjPorModulo[modulo]?.[keyDia] ?? null);
                if (hm?.es_cambio_turno) {
                    cambios += 1;
                    totalCambiosMes += 1;
                }
            }
            if (modulo === 'sobretiempos') {
                codigosSet.add('100%');
                codigosSet.add('50%');
                codigosSet.add('25%');
            }
            if (modulo === 'subsistencias') {
                codigosSet.add('NOR');
                codigosSet.add('ST');
            }
            porAgente[agente.id] = agenteCodigo;
            totalDiasPorAgente[agente.id] = totalPrincipal;
            totalCambiosPorAgente[agente.id] = cambios;
            totalDiasMes = Number((totalDiasMes + totalPrincipal).toFixed(2));
        }

        const codigos = modulo === 'sobretiempos'
            ? ['100%', '50%', '25%']
            : (modulo === 'subsistencias'
                ? ['NOR', 'ST', 'INV']
                : [...codigosSet].sort((a, b) => a.localeCompare(b)));
        this.resumenTurnosCacheKey = key;
        this.resumenTurnosCacheData = {
            codigos,
            porAgente,
            totalPorCodigo,
            totalDiasPorAgente,
            totalCambiosPorAgente,
            totalDiasMes,
            totalCambiosMes,
        };
        return this.resumenTurnosCacheData;
    }

    getResumenTurnosDiario(): Record<number, Record<string, number>> {
        const agentes = this.getAgentesFiltrados();
        const modulo = this.getModuloResumenActivo();
        const filtroTodos = !this.filtroModuloAgentes;
        const agenteIds = agentes.map((a) => a.id).join(',');
        const asignacionesModuloLen = Object.keys(this.asignacionesPorModulo[modulo] || {}).length;
        const asignacionesObjModuloLen = Object.keys(this.asignacionesObjPorModulo[modulo] || {}).length;
        const key = [
            this.selectedYear,
            this.selectedMonth,
            modulo,
            filtroTodos ? '__todos__' : String(this.filtroModuloAgentes || ''),
            agenteIds,
            asignacionesModuloLen,
            asignacionesObjModuloLen,
            this.codigosSecundariosVersion,
            Object.keys(this.sobretiempoRegistrosPorDia).length,
        ].join('|');

        if (this.resumenTurnosDiarioCacheKey === key && this.resumenTurnosDiarioCacheData) {
            return this.resumenTurnosDiarioCacheData;
        }

        const dias = this.daysInMonthCacheado.length
            ? this.daysInMonthCacheado
            : this.getDaysInMonth(this.selectedMonth);
        const porDia: Record<number, Record<string, number>> = {};

        for (const dia of dias) {
            const conteoDia: Record<string, number> = {};
            for (const agente of agentes) {
                if (modulo !== 'vacaciones' && modulo !== 'subsistencias' && this.tieneVacacionesEnDia(agente.id, this.selectedYear, this.selectedMonth, dia)) {
                    continue;
                }
                if (modulo === 'subsistencias') {
                    const registro = this.getSubsistenciaRegistro(agente.id, dia);
                    if (!registro) continue;
                    const codigo = registro.subsistencia_invalida ? 'INV' : (registro.es_sobretiempo ? 'ST' : 'NOR');
                    conteoDia[codigo] = Number(((conteoDia[codigo] || 0) + 1).toFixed(2));
                    continue;
                }
                if (modulo === 'sobretiempos') {
                    const registro = this.getSobretiempoRegistro(agente.id, dia);
                    if (!registro) continue;
                    const h100 = Number(registro.horas_100 || 0);
                    const h50 = Number(registro.horas_50 || 0);
                    const h25 = Number(registro.horas_25 || 0);
                    if (h100 > 0) conteoDia['100%'] = Number(((conteoDia['100%'] || 0) + h100).toFixed(2));
                    if (h50 > 0) conteoDia['50%'] = Number(((conteoDia['50%'] || 0) + h50).toFixed(2));
                    if (h25 > 0) conteoDia['25%'] = Number(((conteoDia['25%'] || 0) + h25).toFixed(2));
                    continue;
                }

                const turnoId = this.getTurnoIdParaConteoYResumen(agente.id, dia, modulo);
                if (!turnoId) continue;
                const moduloCodigo = this.getModuloCodigoResumenParaAgente(modulo, agente.id);
                const codigo = (
                    this.getTurnoCodigo(turnoId, moduloCodigo) ||
                    this.getTurnoCodigo(turnoId) ||
                    ''
                ).trim().toUpperCase();
                if (!codigo) continue;
                if (
                    filtroTodos &&
                    modulo === DEFAULT_CALENDAR_MODULE &&
                    this.esSupervisorAgente(agente.id) &&
                    (codigo === 'O' || codigo === 'V')
                ) {
                    continue;
                }
                conteoDia[codigo] = Number(((conteoDia[codigo] || 0) + 1).toFixed(2));
            }
            porDia[dia] = conteoDia;
        }

        this.resumenTurnosDiarioCacheKey = key;
        this.resumenTurnosDiarioCacheData = porDia;
        return porDia;
    }

    getResumenTurnosDiaItems(dia: number): Array<{ codigo: string; valor: number; color: string; textColor: string }> {
        const porDia = this.getResumenTurnosDiario();
        const conteoDia = porDia[dia] || {};
        const codigosOrdenados = this.getResumenTurnosGrid().codigos;
        const modulo = this.getModuloResumenActivo();
        return codigosOrdenados
            .filter((codigo) => Number(conteoDia[codigo] || 0) > 0)
            .map((codigo) => {
                const codigoNorm = String(codigo || '').trim().toUpperCase();
                let color = '#ffffff';
                if (modulo === 'subsistencias') {
                    if (codigo === 'NOR') color = '#0f766e';
                    else if (codigo === 'ST') color = '#1d4ed8';
                    else if (codigo === 'INV') color = '#b91c1c';
                } else if (modulo === 'sobretiempos') {
                    if (codigo === '100%') color = '#dc2626';
                    else if (codigo === '50%') color = '#2563eb';
                    else if (codigo === '25%') color = '#7c3aed';
                } else {
                    const turnosModulo = this.getTurnosPorModulo(modulo);
                    let turno = turnosModulo.find((t) => String(t.codigo || '').trim().toUpperCase() === codigoNorm);
                    if (!turno && modulo === DEFAULT_CALENDAR_MODULE) {
                        const turnosSupervisores = this.getTurnosPorModulo('supervisores');
                        turno = turnosSupervisores.find((t) => String(t.codigo || '').trim().toUpperCase() === codigoNorm);
                    }
                    if (!turno) {
                        const catalogo = Object.values(this.turnosPorId);
                        turno = catalogo.find((t) => String(t.codigo || '').trim().toUpperCase() === codigoNorm);
                    }
                    if (turno?.id) {
                        color = this.getTurnoColor(turno.id, (turno.modulo_calendario || modulo) as CalendarModule);
                    }

                    if ((color === '#ffffff' || !color) && (codigoNorm === 'O' || codigoNorm === 'V')) {
                        const turnoSupervisor = this.getTurnosPorModulo('supervisores')
                            .find((t) => String(t.codigo || '').trim().toUpperCase() === codigoNorm);
                        if (turnoSupervisor?.id) {
                            color = this.getTurnoColor(turnoSupervisor.id, 'supervisores');
                        }
                        if (color === '#ffffff' || !color) {
                            color = this.getModuloColorAnual('supervisores');
                        }
                    }

                    if (color === '#ffffff' || !color) {
                        color = this.getModuloColorAnual(modulo === DEFAULT_CALENDAR_MODULE ? DEFAULT_CALENDAR_MODULE : modulo);
                    }
                }
                const textColor = this.getContrastText(color);
                return { codigo, valor: Number(conteoDia[codigo] || 0), color, textColor };
            });
    }

    getResumenTotalHeader(): string {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') return 'Total (h)';
        if (modulo === 'subsistencias') return 'Turnos';
        return 'Total';
    }

    getResumenCambiosHeader(): string {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') return 'Horas (h)';
        if (modulo === 'subsistencias') return 'Total $';
        return 'Cambios';
    }

    getResumenTotalTitle(): string {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') {
            return 'Total ponderado de sobretiempo por operador: 100%=x2, 50%=x1.5, 25%=x1.25';
        }
        if (modulo === 'subsistencias') {
            return 'Total de turnos cumplidos para cálculo de subsistencias';
        }
        return 'Conteo total del módulo activo';
    }

    getResumenCambiosTitle(): string {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') {
            return 'Suma real de horas de sobretiempo (100% + 50% + 25%)';
        }
        if (modulo === 'subsistencias') {
            return 'Monto total de subsistencia (turnos cumplidos * valor configurado en backend)';
        }
        return 'Cambios de turno del módulo activo';
    }

    formatResumenGridValue(value: number): string | number {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') {
            const text = this.formatHoras(value);
            return text || '0';
        }
        return value || 0;
    }

    private getSobretiempoRegistro(agenteId: number, dia: number): any | null {
        if (this.esSupervisorAgente(agenteId)) {
            return null;
        }
        if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
            return null;
        }
        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        const registro =
            this.asignacionesObjPorModulo.sobretiempos?.[key]
            || this.sobretiempoRegistrosPorDia[key]
            || null;
        if (!registro) {
            return null;
        }
        return registro;
    }

    private getSubsistenciaRegistro(agenteId: number, dia: number): any | null {
        if (this.esSupervisorAgente(agenteId)) {
            return null;
        }
        if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
            return null;
        }
        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        const registro = this.asignacionesObjPorModulo.subsistencias?.[key] ?? null;
        if (!registro) {
            return null;
        }
        const cumplido = Number(registro.subsistencia_turno_cumplido || 0) > 0;
        if (!cumplido && !registro.subsistencia_invalida) {
            return null;
        }
        return registro;
    }

    getSubsistenciaIndicador(agenteId: number, dia: number): string {
        const registro = this.getSubsistenciaRegistro(agenteId, dia);
        if (!registro || registro.subsistencia_invalida) {
            return '';
        }
        return `$${Number(registro.subsistencia_valor || 0).toFixed(0)}`;
    }

    esSubsistenciaInvalida(agenteId: number, dia: number): boolean {
        const registro = this.getSubsistenciaRegistro(agenteId, dia);
        return !!registro?.subsistencia_invalida;
    }

    esDiaIncompleto(agenteId: number, dia: number): boolean {
        return this.getModuloSubsistenciaInvalidaDia(agenteId, dia) !== null;
    }

    private formatHoras(value: number | null | undefined): string {
        const num = Number(value || 0);
        if (!Number.isFinite(num) || num <= 0) return '';
        const fixed = num.toFixed(2);
        return fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed;
    }

    getCeldaLabel(agenteId: number, dia: number): string {
        if (!this.esAgenteActivo(agenteId)) {
            return 'X';
        }
        if (this.filtroModuloAgentes) {
            const turnoIdFiltro = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                this.filtroModuloAgentes,
            );
            if (this.filtroModuloAgentes === 'subsistencias') {
                if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                    const keyVac = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
                    const vacacionesTurnoId = this.asignacionesVacaciones[keyVac];
                    return this.deduplicarIniciales(
                        this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                        || this.getTurnoCodigo(vacacionesTurnoId)
                        || 'V',
                    );
                }
                const registro = this.getSubsistenciaRegistro(agenteId, dia);
                if (!registro) return '';
                if (registro.subsistencia_invalida) return '//';
                return `$${Number(registro.subsistencia_valor || 0).toFixed(0)}`;
            }
            if (this.filtroModuloAgentes === 'sobretiempos') {
                const registro = this.getSobretiempoRegistro(agenteId, dia);
                if (!registro) return '';
                const partes: string[] = [];
                const h100 = this.formatHoras(registro.horas_100);
                const h50 = this.formatHoras(registro.horas_50);
                const h25 = this.formatHoras(registro.horas_25);
                if (h100) partes.push(`100% ${h100}h`);
                if (h50) partes.push(`50% ${h50}h`);
                if (h25) partes.push(`25% ${h25}h`);
                return partes.join(' + ');
            }
            if (this.filtroModuloAgentes === 'vacaciones') {
                const keyVac = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
                const vacacionesTurnoId = this.asignacionesVacaciones[keyVac];
                return this.deduplicarIniciales(
                    this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                    || this.getTurnoCodigo(vacacionesTurnoId)
                    || (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia) ? 'V' : ''),
                );
            }
            if (
                this.filtroModuloAgentes === DEFAULT_CALENDAR_MODULE &&
                this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)
            ) {
                const keyVac = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
                const vacacionesTurnoId = this.asignacionesVacaciones[keyVac];
                return this.deduplicarIniciales(
                    this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                    || this.getTurnoCodigo(vacacionesTurnoId)
                    || 'V',
                );
            }
            const marcadorSobretiempo = this.sobretiempoMarcadores[`${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`] || '';
            const codigoFiltro = this.getTurnoCodigo(turnoIdFiltro, this.filtroModuloAgentes) || this.getTurnoCodigo(turnoIdFiltro);
            return `${this.deduplicarIniciales(String(codigoFiltro || ''))}${marcadorSobretiempo}`;
        }
        if (this.activeModule === 'subsistencias') {
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                const markerKeyVac = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
                const vacacionesTurnoId = this.asignacionesVacaciones[markerKeyVac];
                const codigoVacaciones = this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                    || this.getTurnoCodigo(vacacionesTurnoId)
                    || 'V';
                return this.deduplicarIniciales(codigoVacaciones);
            }
            const registro = this.getSubsistenciaRegistro(agenteId, dia);
            if (!registro) return '';
            if (registro.subsistencia_invalida) return '//';
            return `$${Number(registro.subsistencia_valor || 0).toFixed(0)}`;
        }
        const markerKey = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
        if (this.activeModule === 'vacaciones') {
            const marcadorSobretiempo = this.sobretiempoMarcadores[markerKey] || '';
            const codigoVacaciones = this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                || this.getTurnoCodigo(vacacionesTurnoId)
                || (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia) ? 'V' : '');
            if (codigoVacaciones) {
                return `${this.deduplicarIniciales(codigoVacaciones)}${marcadorSobretiempo}`;
            }
            const codigosContexto: string[] = [];
            const turnoBaseId = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                DEFAULT_CALENDAR_MODULE,
            );
            const codigoBase = this.getTurnoCodigo(turnoBaseId, DEFAULT_CALENDAR_MODULE)
                || this.getTurnoCodigo(turnoBaseId);
            if (codigoBase) {
                codigosContexto.push(codigoBase);
            }
            const codigosSecundarios = this.getCodigosSecundariosOrdenados(markerKey);
            for (const codigo of codigosSecundarios) {
                if (codigo) {
                    codigosContexto.push(codigo);
                }
            }

            const codigosUnicos = Array.from(
                new Set(
                    codigosContexto
                        .map((codigo) => String(codigo || '').trim().toUpperCase())
                        .filter(Boolean),
                ),
            ).slice(0, 2);

            if (codigosUnicos.length) {
                const codigoFinal = this.combinarCodigosPorInicial(codigosUnicos);
                return `${codigoFinal}${marcadorSobretiempo}`;
            }

            return marcadorSobretiempo;
        }
        if (
            (vacacionesTurnoId != null && vacacionesTurnoId !== 0) ||
            this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)
        ) {
            const codigoVacaciones = this.getTurnoCodigo(vacacionesTurnoId, 'vacaciones')
                || this.getTurnoCodigo(vacacionesTurnoId)
                || 'V';
            return this.deduplicarIniciales(codigoVacaciones);
        }
        if (this.activeModule === 'supervisores') {
            const turnoId = this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
            const codigo = this.getTurnoCodigo(turnoId, 'supervisores') || this.getTurnoCodigo(turnoId);
            return this.deduplicarIniciales(codigo || '');
        }
        if (this.activeModule !== 'sobretiempos') {
            const turnoIdActivo = this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
            const usarTurnoBasePorSobretiempo =
                !turnoIdActivo &&
                this.esModuloAsignacionSecundario(this.activeModule) &&
                this.tieneMarcaSobretiempo(agenteId, dia);
            const turnoId = usarTurnoBasePorSobretiempo
                ? this.getTurnoIdPorModulo(agenteId, this.selectedYear, this.selectedMonth, dia, DEFAULT_CALENDAR_MODULE)
                : turnoIdActivo;
            const codigo = String(
                this.getTurnoCodigo(turnoId, this.activeModule)
                || this.getTurnoCodigo(turnoId, DEFAULT_CALENDAR_MODULE)
                || this.getTurnoCodigo(turnoId)
                || '',
            ).trim().toUpperCase();
            const codigosSecundarios = this.getCodigosSecundariosOrdenados(markerKey);
            const marcadorSobretiempo = this.sobretiempoMarcadores[markerKey] || '';
            const incompleto = this.esDiaIncompleto(agenteId, dia);
            const esVistaCombinada = this.mostrarVistaCombinadaTurnos();
            const codigos = (esVistaCombinada ? [codigo, ...codigosSecundarios] : [codigo]).filter(Boolean);
            const dedup = Array.from(new Set(codigos));
            const maxCodigos = this.getMaxCapasVisualesCelda();
            const visibles = dedup.slice(0, maxCodigos);
            if (visibles.length) {
                const codigoFinal = esVistaCombinada
                    ? this.combinarCodigosPorInicial(visibles)
                    : visibles[0];
                return `${incompleto ? '//' : ''}${codigoFinal}${marcadorSobretiempo}`;
            }
            return `${incompleto ? '//' : ''}${marcadorSobretiempo}`;
        }

        const registro = this.getSobretiempoRegistro(agenteId, dia);
        if (!registro) return '';

        const partes: string[] = [];
        const h100 = this.formatHoras(registro.horas_100);
        const h50 = this.formatHoras(registro.horas_50);
        const h25 = this.formatHoras(registro.horas_25);

        if (h100) partes.push(`100% ${h100}h`);
        if (h50) partes.push(`50% ${h50}h`);
        if (h25) partes.push(`25% ${h25}h`);

        return partes.join(' + ');
    }

    private combinarCodigosPorInicial(codigos: string[]): string {
        return combineCodesByInitial(codigos);
    }

    private esModuloAsignacionSecundario(modulo: CalendarModule): boolean {
        return modulo === 'bitacora' || modulo === 'reclamos_en_linea' || modulo === 'servicios_en_linea';
    }

    private readonly modulosCoexistenciaBicolor: CalendarModule[] = [
        DEFAULT_CALENDAR_MODULE,
        'supervisores',
        'bitacora',
        'reclamos_en_linea',
        'servicios_en_linea',
    ];

    private obtenerModulosConAsignacionCoexistente(
        agenteId: number,
        anio: number,
        mes: number,
        dia: number,
    ): Set<CalendarModule> {
        const modulos = new Set<CalendarModule>();
        for (const modulo of this.modulosCoexistenciaBicolor) {
            const turnoId = this.getTurnoIdPorModulo(agenteId, anio, mes, dia, modulo);
            if (turnoId) {
                modulos.add(modulo);
            }
        }
        return modulos;
    }

    private excedeLimiteBicolorEnObjetivos(
        objetivos: Array<{ agenteId: number; dia: number }>,
        anio: number,
        mes: number,
        modulosAAsignar: CalendarModule[],
    ): boolean {
        const modulosControlados = modulosAAsignar.filter((modulo) =>
            this.modulosCoexistenciaBicolor.includes(modulo),
        );
        if (!modulosControlados.length) {
            return false;
        }
        for (const objetivo of objetivos) {
            const modulosFinales = this.obtenerModulosConAsignacionCoexistente(
                objetivo.agenteId,
                anio,
                mes,
                objetivo.dia,
            );
            for (const modulo of modulosControlados) {
                modulosFinales.add(modulo);
            }
            if (modulosFinales.size > 2) {
                return true;
            }
        }
        return false;
    }

    private mostrarVistaCombinadaTurnos(): boolean {
        if (this.filtroModuloAgentes) return false;
        if (this.activeModule === DEFAULT_CALENDAR_MODULE) return true;
        return this.esModuloAsignacionSecundario(this.activeModule);
    }

    private getMaxCapasVisualesCelda(): number {
        if (!this.mostrarVistaCombinadaTurnos()) {
            return 1;
        }
        return 2;
    }

    private getModuloOrdenPrioridad(modulo: CalendarModule): number {
        const ordenDefecto: CalendarModule[] = [
            'bitacora',
            'reclamos_en_linea',
            'servicios_en_linea',
            'supervisores',
            'turnos',
            'vacaciones',
            'subsistencias',
            'sobretiempos',
        ];
        const porSeleccion = this.turnosRapidosSeleccionados.findIndex((item) => item.modulo === modulo);
        if (porSeleccion >= 0) {
            return porSeleccion;
        }
        const idx = ordenDefecto.indexOf(modulo);
        return idx >= 0 ? idx + 100 : 999;
    }

    private getCodigosSecundariosOrdenados(key: string): string[] {
        const secundarios = this.asignacionesModulosSecundariosPorDia[key] || [];
        const ordered = secundarios
            .slice()
            .sort((a, b) => this.getModuloOrdenPrioridad(a.modulo) - this.getModuloOrdenPrioridad(b.modulo))
            .map((item) => this.getTurnoCodigo(item.turnoId, item.modulo) || this.getTurnoCodigo(item.turnoId) || '')
            .map((codigo) => String(codigo || '').trim().toUpperCase())
            .filter(Boolean);
        const vistos = new Set<string>();
        const out: string[] = [];
        for (const codigo of ordered) {
            if (vistos.has(codigo)) continue;
            vistos.add(codigo);
            out.push(codigo);
        }
        return out;
    }

    private tieneContenidoEnCeldaPorModulo(agenteId: number, dia: number, modulo: CalendarModule): boolean {
        const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        if (!this.esAgenteActivo(agenteId)) {
            return false;
        }
        if (modulo === 'vacaciones') {
            return this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)
                || Number(this.asignacionesVacaciones[key] || 0) > 0;
        }
        if (modulo === 'sobretiempos') {
            const registro = this.sobretiempoRegistrosPorDia[key] ?? this.asignacionesObjPorModulo.sobretiempos?.[key] ?? null;
            return this.tieneContenidoAsignacionModulo('sobretiempos', registro);
        }
        if (modulo === 'subsistencias') {
            const registro = this.asignacionesObjPorModulo.subsistencias?.[key] ?? null;
            return this.tieneContenidoAsignacionModulo('subsistencias', registro)
                || this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia);
        }
        const turnoId = this.getTurnoIdPorModulo(agenteId, this.selectedYear, this.selectedMonth, dia, modulo);
        if (turnoId != null && turnoId !== 0) {
            return true;
        }
        if (modulo === DEFAULT_CALENDAR_MODULE) {
            return (this.asignacionesModulosSecundariosPorDia[key] || []).length > 0
                || !!this.sobretiempoRegistrosPorDia[key]
                || this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia);
        }
        const registroModulo = this.asignacionesObjPorModulo[modulo]?.[key] ?? null;
        return this.tieneContenidoAsignacionModulo(modulo, registroModulo);
    }

    debeOcultarCeldaPorFiltro(agenteId: number, dia: number): boolean {
        const modulo = this.filtroModuloAgentes;
        if (!modulo) {
            return false;
        }
        return !this.tieneContenidoEnCeldaPorModulo(agenteId, dia, modulo);
    }

    debeBlurCeldaPorCoexistencia(agenteId: number, dia: number): boolean {
        // Con filtro de módulo activo, el blur lo maneja debeOcultarCeldaPorFiltro.
        if (this.filtroModuloAgentes) {
            return false;
        }
        // En filtro "Todos" no aplicar blur de coexistencia.
        return false;
    }

    getCeldaBackground(agenteId: number, dia: number): string {
        if (!this.esAgenteActivo(agenteId)) {
            return '#ffffff';
        }
        const markerKey = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
        if (this.filtroModuloAgentes) {
            if (this.filtroModuloAgentes === 'vacaciones') {
                const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
                if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                    return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
                }
                if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                    return this.getModuloColorAnual('vacaciones');
                }
                return '#ffffff';
            }
            if (this.filtroModuloAgentes === 'subsistencias') {
                if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                    const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
                    if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                        return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
                    }
                    return this.getModuloColorAnual('vacaciones');
                }
                const registro = this.getSubsistenciaRegistro(agenteId, dia);
                if (!registro) {
                    return '#ffffff';
                }
                if (registro.subsistencia_invalida) {
                    return '#b91c1c';
                }
                return registro.es_sobretiempo ? '#155e75' : '#0f766e';
            }
            if (this.filtroModuloAgentes === 'sobretiempos') {
                const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
                if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                    return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
                }
                if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                    return this.getModuloColorAnual('vacaciones');
                }
                return this.getSobretiempoColor(agenteId, dia) || '#ffffff';
            }
            if (
                this.filtroModuloAgentes === DEFAULT_CALENDAR_MODULE &&
                this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)
            ) {
                const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
                if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                    return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
                }
                return this.getModuloColorAnual('vacaciones');
            }
            const turnoIdFiltro = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                this.filtroModuloAgentes,
            );
            if (turnoIdFiltro != null && turnoIdFiltro !== 0) {
                return this.getTurnoColor(turnoIdFiltro, this.filtroModuloAgentes) || this.getTurnoColor(turnoIdFiltro);
            }
            return '#ffffff';
        }
        if (this.activeModule === 'sobretiempos') {
            if (this.esSupervisorAgente(agenteId)) {
                return '#ffffff';
            }
            const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
            if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                return this.getTurnoColor(vacacionesTurnoId, 'vacaciones');
            }
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                return this.getModuloColorAnual('vacaciones');
            }
            return this.getCeldaColor(agenteId, dia);
        }
        if (this.activeModule === 'subsistencias') {
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
                if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                    return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
                }
                return this.getModuloColorAnual('vacaciones');
            }
            const registro = this.getSubsistenciaRegistro(agenteId, dia);
            if (!registro) {
                return '#ffffff';
            }
            if (registro.subsistencia_invalida) {
                return '#b91c1c';
            }
            return registro.es_sobretiempo ? '#155e75' : '#0f766e';
        }
        if (this.activeModule === 'supervisores') {
            return this.getColorSupervisorCelda(agenteId, dia);
        }
        if (this.activeModule === 'vacaciones') {
            const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
            if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
                return this.getTurnoColor(vacacionesTurnoId, 'vacaciones') || this.getTurnoColor(vacacionesTurnoId);
            }
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                return this.getModuloColorAnual('vacaciones');
            }
            const paletaContexto: string[] = [];
            const turnoBaseId = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                DEFAULT_CALENDAR_MODULE,
            );
            if (turnoBaseId) {
                const colorBase = this.getTurnoColor(turnoBaseId, DEFAULT_CALENDAR_MODULE) || this.getTurnoColor(turnoBaseId);
                if (colorBase && colorBase !== '#ffffff') {
                    paletaContexto.push(colorBase);
                }
            }
            const secundariosDia = (this.asignacionesModulosSecundariosPorDia[markerKey] || [])
                .filter((item) => item.modulo !== 'vacaciones');
            for (const item of secundariosDia) {
                const colorSecundario = this.getTurnoColor(item.turnoId, item.modulo);
                if (colorSecundario && colorSecundario !== '#ffffff') {
                    paletaContexto.push(colorSecundario);
                }
            }
            const paletaUnica = Array.from(new Set(paletaContexto)).slice(0, 2);
            if (paletaUnica.length > 1) {
                const porcentaje = 100 / paletaUnica.length;
                const stops = paletaUnica.map((c, i) => {
                    const inicio = i * porcentaje;
                    const fin = (i + 1) * porcentaje;
                    return `${c} ${inicio}% ${fin}%`;
                }).join(', ');
                return `linear-gradient(90deg, ${stops})`;
            }
            if (paletaUnica.length === 1) {
                return paletaUnica[0];
            }

            if (this.tieneMarcaSobretiempo(agenteId, dia)) {
                const colorSobretiempo = this.getSobretiempoColor(agenteId, dia);
                if (colorSobretiempo) {
                    return colorSobretiempo;
                }
            }
            return '#ffffff';
        }
        const vacacionesTurnoId = this.asignacionesVacaciones[markerKey];
        if (vacacionesTurnoId != null && vacacionesTurnoId !== 0) {
            return this.getTurnoColor(vacacionesTurnoId);
        }
        if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
            return this.getModuloColorAnual('vacaciones');
        }
        const turnoIdActivo = this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
        const usarTurnoBasePorSobretiempo =
            !turnoIdActivo &&
            this.esModuloAsignacionSecundario(this.activeModule) &&
            this.tieneMarcaSobretiempo(agenteId, dia);
        const turnoId = usarTurnoBasePorSobretiempo
            ? this.getTurnoIdPorModulo(agenteId, this.selectedYear, this.selectedMonth, dia, DEFAULT_CALENDAR_MODULE)
            : turnoIdActivo;
        const paletaBase: string[] = [];
        if (turnoId) {
            const colorBase = this.getTurnoColor(turnoId, usarTurnoBasePorSobretiempo ? DEFAULT_CALENDAR_MODULE : this.activeModule) || this.getTurnoColor(turnoId);
            if (colorBase && colorBase !== '#ffffff') {
                paletaBase.push(colorBase);
            }
        }

        const secundariosDia = this.asignacionesModulosSecundariosPorDia[markerKey] || [];
        const ordenModulosSeleccionados = this.turnosRapidosSeleccionados.map((item) => item.modulo);
        const prioridadModulos = new Map<CalendarModule, number>();
        ordenModulosSeleccionados.forEach((mod, idx) => {
            if (!prioridadModulos.has(mod)) prioridadModulos.set(mod, idx);
        });
        const secundariosOrdenados = secundariosDia
            .slice()
            .sort((a, b) => {
                const pa = prioridadModulos.get(a.modulo) ?? Number.MAX_SAFE_INTEGER;
                const pb = prioridadModulos.get(b.modulo) ?? Number.MAX_SAFE_INTEGER;
                if (pa !== pb) return pa - pb;
                return String(a.modulo).localeCompare(String(b.modulo));
            });
        const secundariosVisibles = this.mostrarVistaCombinadaTurnos()
            ? secundariosOrdenados
            : secundariosOrdenados.filter((item) => item.modulo === this.activeModule);

        let coloresSecundarios = secundariosVisibles
            .map((item) => this.getTurnoColor(item.turnoId, item.modulo))
            .filter((color) => !!color && color !== '#ffffff');
        const incluirBase = this.mostrarVistaCombinadaTurnos() || usarTurnoBasePorSobretiempo;
        let paleta = Array.from(new Set([...(incluirBase ? paletaBase : []), ...coloresSecundarios])) as string[];
        const maxColores = this.getMaxCapasVisualesCelda();
        if (paleta.length > maxColores) {
            paleta = paleta.slice(0, maxColores);
        }
        if (paleta.length > 1) {
            const porcentaje = 100 / paleta.length;
            const stops = paleta.map((c, i) => {
                const inicio = i * porcentaje;
                const fin = (i + 1) * porcentaje;
                return `${c} ${inicio}% ${fin}%`;
            }).join(', ');
            return `linear-gradient(90deg, ${stops})`;
        }
        if (paleta.length === 1) return paleta[0];
        const sobretiempoColor = this.getSobretiempoColor(agenteId, dia);
        if (sobretiempoColor) {
            return sobretiempoColor;
        }
        return '#ffffff';
    }

    tieneMarcaSobretiempo(agenteId: number, dia: number): boolean {
        if (!this.esAgenteActivo(agenteId)) {
            return false;
        }
        return !!this.getSobretiempoRegistro(agenteId, dia);
    }

    getCeldaColor(agenteId: number, dia: number): string {
        if (!this.esAgenteActivo(agenteId)) {
            return '#ffffff';
        }
        if (this.activeModule === 'supervisores') {
            return this.getColorSupervisorCelda(agenteId, dia);
        }
        if (this.activeModule !== 'sobretiempos') {
            if (this.activeModule === 'subsistencias') {
                return '#0c4a6e';
            }
            const turnoId = this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
            if (turnoId) {
                return this.getTurnoColor(turnoId);
            }
            return this.getSobretiempoColor(agenteId, dia) || '#ffffff';
        }

        const registro = this.getSobretiempoRegistro(agenteId, dia);
        if (!registro) return '#ffffff';
        return this.getSobretiempoColor(agenteId, dia) || '#ffffff';
    }

    private getColorSupervisorCelda(agenteId: number, dia: number): string {
        const turnoId = this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
        if (!turnoId) {
            return '#ffffff';
        }
        const colorModulo = this.getTurnoColor(turnoId, 'supervisores');
        if (colorModulo && colorModulo !== '#ffffff') {
            return colorModulo;
        }
        const colorGeneral = this.getTurnoColor(turnoId);
        if (colorGeneral && colorGeneral !== '#ffffff') {
            return colorGeneral;
        }
        const fecha = new Date(this.selectedYear, this.selectedMonth - 1, dia);
        const reglaSupervisor = this.getReglaActivaPorModulo(agenteId, fecha, 'supervisores');
        const colorRegla = String(reglaSupervisor?.color_identificacion || '').trim();
        if (colorRegla) {
            return colorRegla;
        }
        return this.getModuloColorAnual('supervisores');
    }

    private getSobretiempoColor(agenteId: number, dia: number): string | null {
        const registro = this.getSobretiempoRegistro(agenteId, dia);
        if (!registro) return null;
        if (Number(registro.horas_100 || 0) > 0) return '#bbf7d0';
        // Colores intensos para que se distingan claramente en el calendario de sobretiempos.
        if (Number(registro.horas_50 || 0) > 0) return '#2563eb';
        if (Number(registro.horas_25 || 0) > 0) return '#7c3aed';
        return '#e2e8f0';
    }

    esCeldaVacia(agenteId: number, dia: number): boolean {
        if (!this.esAgenteActivo(agenteId)) {
            return true;
        }
        if (this.filtroModuloAgentes) {
            return !this.tieneContenidoEnCeldaPorModulo(agenteId, dia, this.filtroModuloAgentes);
        }
        if (this.activeModule === 'subsistencias') {
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                return false;
            }
            return !this.getSubsistenciaRegistro(agenteId, dia);
        }
        if (this.activeModule === 'vacaciones') {
            const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
            if (this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
                return false;
            }
            const turnoBaseId = this.getTurnoIdPorModulo(
                agenteId,
                this.selectedYear,
                this.selectedMonth,
                dia,
                DEFAULT_CALENDAR_MODULE,
            );
            if (turnoBaseId) {
                return false;
            }
            if ((this.asignacionesModulosSecundariosPorDia[key] || []).length > 0) {
                return false;
            }
            return !this.getSobretiempoRegistro(agenteId, dia);
        }
        if (this.activeModule === 'sobretiempos' && this.tieneVacacionesEnDia(agenteId, this.selectedYear, this.selectedMonth, dia)) {
            return false;
        }
        if (this.activeModule !== 'sobretiempos') {
            const sinTurno = !this.getTurnoIdCelda(agenteId, this.selectedYear, this.selectedMonth, dia);
            if (!sinTurno) return false;
            const key = `${agenteId}-${this.selectedYear}-${this.selectedMonth}-${dia}`;
            if ((this.asignacionesModulosSecundariosPorDia[key] || []).length > 0) return false;
            return !this.getSobretiempoRegistro(agenteId, dia);
        }
        return !this.getSobretiempoRegistro(agenteId, dia);
    }

    getSobretiempoPreview(): { total: string; nocturnas: string } {
        const inicio = this.modalDia.horaInicio;
        const fin = this.modalDia.horaFin;
        if (!inicio || !fin) {
            return { total: '0', nocturnas: '0' };
        }

        const toMin = (val: string) => {
            const [h, m] = val.split(':').map(Number);
            if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
            return h * 60 + m;
        };
        const start = toMin(inicio);
        const end = toMin(fin);
        const totalMin = end >= start ? end - start : (1440 - start) + end;
        const overlap = (aStart: number, aEnd: number, bStart: number, bEnd: number) => {
            const expand = (s: number, e: number) => (e >= s ? [[s, e]] : [[s, 1440], [0, e]]);
            let total = 0;
            for (const [sa, ea] of expand(aStart, aEnd)) {
                for (const [sb, eb] of expand(bStart, bEnd)) {
                    const left = Math.max(sa, sb);
                    const right = Math.min(ea, eb);
                    if (right > left) total += right - left;
                }
            }
            return total;
        };
        const nightMin = overlap(start, end, 19 * 60, 6 * 60);
        const total = (totalMin / 60).toFixed(2).replace(/\.00$/, '');
        const nocturnas = (nightMin / 60).toFixed(2).replace(/\.00$/, '');
        return { total, nocturnas };
    }

    getResumenSobretiempos(): { porcentaje: number; horasTotales: number; horas100: number; horas50: number; horas25: number } {
        const agentes = this.getAgentesFiltrados();
        const dias = this.daysInMonthCacheado.length ? this.daysInMonthCacheado : this.getDaysInMonth(this.selectedMonth);
        const totalCeldas = agentes.length * dias.length;

        let celdasConSobretiempo = 0;
        let horas100 = 0;
        let horas50 = 0;
        let horas25 = 0;

        for (const agente of agentes) {
            for (const dia of dias) {
                const registro = this.getSobretiempoRegistro(agente.id, dia);
                if (!registro) continue;
                const h100 = Number(registro.horas_100 || 0);
                const h50 = Number(registro.horas_50 || 0);
                const h25 = Number(registro.horas_25 || 0);
                const suma = h100 + h50 + h25;
                if (suma > 0) {
                    celdasConSobretiempo += 1;
                }
                horas100 += h100;
                horas50 += h50;
                horas25 += h25;
            }
        }

        const porcentaje = totalCeldas > 0 ? Number(((celdasConSobretiempo / totalCeldas) * 100).toFixed(1)) : 0;
        const horasTotales = Number(((horas100 * 2) + (horas50 * 1.5) + (horas25 * 1.25)).toFixed(2));
        return {
            porcentaje,
            horasTotales,
            horas100: Number(horas100.toFixed(2)),
            horas50: Number(horas50.toFixed(2)),
            horas25: Number(horas25.toFixed(2)),
        };
    }

    getResumenSubsistencias(): { turnos: number; total: number } {
        const agentes = this.getAgentesFiltrados();
        const dias = this.daysInMonthCacheado.length ? this.daysInMonthCacheado : this.getDaysInMonth(this.selectedMonth);
        let turnos = 0;
        let total = 0;
        for (const agente of agentes) {
            for (const dia of dias) {
                const registro = this.getSubsistenciaRegistro(agente.id, dia);
                if (registro && !registro.subsistencia_invalida) {
                    turnos += 1;
                    total += Number(registro.subsistencia_valor || 0);
                }
            }
        }
        return {
            turnos,
            total: Number(total.toFixed(2)),
        };
    }

    formatResumenCambiosValue(value: number): string | number {
        const modulo = this.getModuloResumenActivo();
        if (modulo === 'sobretiempos') {
            return this.formatHoras(value) || '0';
        }
        if (modulo === 'subsistencias') {
            return `$${Number(value || 0).toFixed(0)}`;
        }
        return this.formatResumenGridValue(value);
    }

    getTurnoColor(turnoId: number | null | undefined, modulo?: CalendarModule): string {
        if (!turnoId) return '#ffffff';
        let turno = this.getTurnoPorModuloId(turnoId, modulo);
        if (!turno && modulo) {
            // Fallback: algunos catálogos no incluyen modulo_calendario en la carga general.
            turno = this.getTurnoPorModuloId(turnoId);
        }
        if (!turno) return '#ffffff';

        if (turno.color) {
            return turno.color;
        }

        const moduloFallback = (modulo || turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) as CalendarModule;
        return this.getModuloColorAnual(moduloFallback);
    }

    private getTurnoPorModuloId(turnoId: number, modulo?: CalendarModule): Turno | null {
        if (modulo) {
            const listaModulo = this.turnosPorModulo[modulo] || [];
            const turnoModulo = listaModulo.find((t) => t.id === turnoId);
            if (turnoModulo) return turnoModulo;
        }
        const turnoCatalogo = this.turnosPorId[turnoId];
        if (turnoCatalogo && (!modulo || turnoCatalogo.modulo_calendario === modulo)) {
            return turnoCatalogo;
        }
        const turnoLocal = this.turnos.find((t) => t.id === turnoId && (!modulo || t.modulo_calendario === modulo));
        if (turnoLocal) return turnoLocal;
        if (!modulo) return turnoCatalogo || null;
        for (const lista of Object.values(this.turnosPorModulo)) {
            const found = (lista || []).find((t) => t.id === turnoId && t.modulo_calendario === modulo);
            if (found) return found;
        }
        return turnoCatalogo || null;
    }

    private abrirModalOperadorInactivo(agente: Agente): void {
        this.operadorInactivoDetalle = {
            nombre: `${agente.nombre} ${agente.apellido || ''}`.trim(),
            meses: this.months.map((m) => this.getMonthName(m)),
        };
        this.mostrandoModalOperadorInactivo = true;
    }

    cerrarModalOperadorInactivo(): void {
        this.mostrandoModalOperadorInactivo = false;
    }

    getDecorClassByModule(module: CalendarModule): string {
        if (module === 'reclamos_en_linea') {
            return 'decor-reclamos';
        }
        if (module === 'bitacora') {
            return 'decor-bitacora';
        }
        if (module === 'servicios_en_linea') {
            return 'decor-servicios';
        }
        return '';
    }

    getTurnoDecorClasses(hm: any): string[] {
        const classes: string[] = [];
        if (hm?.es_cambio_turno) {
            classes.push('cambio-turno');
        }
        return classes;
    }

    modoZoom = false;
    calendarPanActive = false;
    private calendarPanPointerId: number | null = null;
    private calendarPanStartX = 0;
    private calendarPanStartY = 0;
    private calendarPanOriginLeft = 0;
    private calendarPanOriginTop = 0;
    mostrarIndicadores = false;
    zoomScale = 1;
    readonly zoomScaleMin = 0.7;
    readonly zoomScaleMax = 1.45;
    readonly zoomScaleStep = 0.05;
    private fijarIndicadores = false;

    toggleZoom(): void {
        this.calendarPanActive = false;
        this.calendarPanPointerId = null;
        this.modoZoom = !this.modoZoom;
        if (this.modoZoom) {
            document.body.classList.add('zoom-calendar-open');
            this.zoomScale = 1;
        } else {
            document.body.classList.remove('zoom-calendar-open');
            this.zoomScale = 1;
        }
    }

    onCalendarShellKeydown(event: KeyboardEvent): void {
        const shell = event.currentTarget as HTMLElement | null;
        if (!shell) {
            return;
        }
        const dayWidth = this.getCalendarDayWidthPx(shell);
        const rowHeight = this.getCalendarRowHeightPx(shell);
        let left = 0;
        let top = 0;
        let handled = true;

        switch (event.key) {
            case 'ArrowLeft':
                left = -dayWidth * (event.shiftKey ? 7 : 1);
                break;
            case 'ArrowRight':
                left = dayWidth * (event.shiftKey ? 7 : 1);
                break;
            case 'ArrowUp':
                top = -rowHeight;
                break;
            case 'ArrowDown':
                top = rowHeight;
                break;
            case 'PageUp':
                left = -dayWidth * 7;
                break;
            case 'PageDown':
                left = dayWidth * 7;
                break;
            case 'Home':
                shell.scrollTo({ left: 0, top: shell.scrollTop, behavior: 'smooth' });
                break;
            case 'End':
                shell.scrollTo({ left: shell.scrollWidth, top: shell.scrollTop, behavior: 'smooth' });
                break;
            default:
                handled = false;
        }

        if (!handled) {
            return;
        }

        event.preventDefault();
        if (left || top) {
            shell.scrollBy({ left, top, behavior: 'smooth' });
        }
    }

    onCalendarShellPointerDown(event: PointerEvent): void {
        if (event.pointerType === 'mouse' && event.button !== 0) {
            return;
        }
        const shell = event.currentTarget as HTMLElement | null;
        if (!shell) {
            return;
        }
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, input, select, textarea, a, label, .period-input')) {
            return;
        }

        this.calendarPanActive = true;
        this.calendarPanPointerId = event.pointerId;
        this.calendarPanStartX = event.clientX;
        this.calendarPanStartY = event.clientY;
        this.calendarPanOriginLeft = shell.scrollLeft;
        this.calendarPanOriginTop = shell.scrollTop;

        try {
            shell.setPointerCapture(event.pointerId);
        } catch {
            // no-op
        }
        event.preventDefault();
    }

    onCalendarShellPointerMove(event: PointerEvent): void {
        if (!this.calendarPanActive || this.calendarPanPointerId !== event.pointerId) {
            return;
        }
        const shell = event.currentTarget as HTMLElement | null;
        if (!shell) {
            return;
        }
        const deltaX = event.clientX - this.calendarPanStartX;
        const deltaY = event.clientY - this.calendarPanStartY;
        shell.scrollLeft = this.calendarPanOriginLeft - deltaX;
        shell.scrollTop = this.calendarPanOriginTop - deltaY;
    }

    onCalendarShellPointerUp(event: PointerEvent): void {
        this.finalizarArrastreCalendario(event.currentTarget as HTMLElement | null, event.pointerId);
    }

    private finalizarArrastreCalendario(shell: HTMLElement | null, pointerId?: number): void {
        if (!this.calendarPanActive) {
            return;
        }
        if (pointerId != null && this.calendarPanPointerId != null && pointerId !== this.calendarPanPointerId) {
            return;
        }
        if (shell && this.calendarPanPointerId != null) {
            try {
                shell.releasePointerCapture(this.calendarPanPointerId);
            } catch {
                // no-op
            }
        }
        this.calendarPanActive = false;
        this.calendarPanPointerId = null;
    }

    private getCalendarDayWidthPx(shell: HTMLElement): number {
        const firstDayHeader = shell.querySelector('.calendar-day-header') as HTMLElement | null;
        const width = firstDayHeader?.getBoundingClientRect().width || 0;
        if (width > 0) {
            return Math.round(width);
        }
        return this.modoZoom ? 26 : 50;
    }

    private getCalendarRowHeightPx(shell: HTMLElement): number {
        const firstRowCell = shell.querySelector('.calendar-day-cell') as HTMLElement | null;
        const height = firstRowCell?.getBoundingClientRect().height || 0;
        if (height > 0) {
            return Math.round(height);
        }
        return this.modoZoom ? 30 : 40;
    }

    zoomScaleLabel(): string {
        return `${Math.round(this.zoomScale * 100)}%`;
    }

    zoomIn(): void {
        this.zoomScale = this.clampZoomScale(this.zoomScale + this.zoomScaleStep);
    }

    zoomOut(): void {
        this.zoomScale = this.clampZoomScale(this.zoomScale - this.zoomScaleStep);
    }

    resetZoomScale(): void {
        this.zoomScale = 1;
    }

    toggleIndicadores(event?: Event): void {
        if (event) {
            event.preventDefault();
        }
        this.fijarIndicadores = !this.fijarIndicadores;
        this.mostrarIndicadores = this.fijarIndicadores;
    }

    onIndicadoresMouseEnter(): void {
        this.mostrarIndicadores = true;
    }

    onIndicadoresMouseLeave(): void {
        if (!this.fijarIndicadores) {
            this.mostrarIndicadores = false;
        }
    }

    private cerrarIndicadores(): void {
        this.fijarIndicadores = false;
        this.mostrarIndicadores = false;
    }

    @HostListener('window:resize')
    onWindowResize(): void {
        if (this.modoZoom) {
            this.zoomScale = this.clampZoomScale(this.zoomScale);
        }
    }

    private clampZoomScale(value: number): number {
        return Math.min(this.zoomScaleMax, Math.max(this.zoomScaleMin, Number(value) || 1));
    }

    getOperadorCompactLabel(agente: Agente): string {
        const nombre = (agente?.nombre || '').trim().split(/\s+/).filter(Boolean);
        const apellido = (agente?.apellido || '').trim().split(/\s+/).filter(Boolean);
        const nombreCompleto = [...nombre.slice(0, 2), ...apellido.slice(0, 2)].join(' ').trim();
        return nombreCompleto || `#${agente?.id ?? ''}`;
    }

    getOperadorNombreLinea1(agente: Agente): string {
        const nombre = (agente?.nombre || '').trim().split(/\s+/).filter(Boolean);
        const linea1 = nombre.slice(0, 2).join(' ').trim();
        return linea1 || `#${agente?.id ?? ''}`;
    }

    getOperadorNombreLinea2(agente: Agente): string {
        const apellido = (agente?.apellido || '').trim().split(/\s+/).filter(Boolean);
        return apellido.slice(0, 2).join(' ').trim();
    }

    isDiaFinSemana(day: number): boolean {
        const dow = new Date(this.selectedYear, this.selectedMonth - 1, day).getDay();
        return dow === 0 || dow === 6;
    }

    abrirAsignarModulos(): void {
        this.cerrarIndicadores();
        this.operadoresSeleccionadosModulos = {};
        this.calendariosSeleccionadosModulos = {};
        this.advertenciasPertenenciaModulos = [];
        this.notificacionesModulos = [];
        this.vistaModulosOperadorId = null;
        this.modulosMesInicio = this.selectedMonth;
        this.modulosMesFin = this.selectedMonth;
        this.pasoAsignarModulos = 'seleccion';
        this.modulosMesSeleccionadoDetalle = null;
        this.modulosMesAsignadoConfirmado = null;
        this.modulosDiasSeleccionados = {};
        this.modulosTurnoSeleccionadoPorCalendario = {};
        this.modulosTipoSobretiempo = 'suplementaria';
        this.mostrandoAsignarModulos = true;
        this.cargarNotificacionesVencimiento();
    }

    cerrarAsignarModulos(): void {
        this.mostrandoAsignarModulos = false;
        this.advertenciasPertenenciaModulos = [];
        this.notificacionesModulos = [];
        this.vistaModulosOperadorId = null;
        this.pasoAsignarModulos = 'seleccion';
        this.modulosMesSeleccionadoDetalle = null;
        this.modulosMesAsignadoConfirmado = null;
        this.modulosDiasSeleccionados = {};
        this.modulosTurnoSeleccionadoPorCalendario = {};
    }

    getOperadoresParaAsignarModulos(): Agente[] {
        return this.agentes.filter((a) => a.activo);
    }

    getModulosNoDefault(): Array<{ key: CalendarModule; label: string }> {
        return this.calendarModules.filter((m) => m.key !== DEFAULT_CALENDAR_MODULE);
    }

    getModulosAsignablesWizard(): Array<{ key: CalendarModule; label: string }> {
        return this.calendarModules.filter((m) => m.key !== 'vacaciones' && m.key !== 'subsistencias');
    }

    async retirarCalendariosOperadorMes(agenteId: number): Promise<void> {
        const anio = this.selectedYear;
        const mes = this.selectedMonth;
        const inicioMes = `${anio}-${String(mes).padStart(2, '0')}-01`;
        const finMes = `${anio}-${String(mes).padStart(2, '0')}-${String(new Date(anio, mes, 0).getDate()).padStart(2, '0')}`;
        const modulos = [...new Set(
            this.reglasCalendarioTodos
                .filter(
                    (regla) =>
                        regla.agente_id === agenteId &&
                        regla.activo &&
                        regla.modulo_calendario !== DEFAULT_CALENDAR_MODULE &&
                        regla.fecha_inicio <= finMes &&
                        regla.fecha_fin >= inicioMes,
                )
                .map((regla) => regla.modulo_calendario as CalendarModule),
        )];
        if (!modulos.length) {
            return;
        }
        const agente = this.agentes.find((a) => a.id === agenteId);
        const nombre = agente ? `${agente.nombre} ${agente.apellido || ''}`.trim() : `Operador #${agenteId}`;
        const etiquetas = modulos
            .map((modulo) => this.calendarModules.find((m) => m.key === modulo)?.label || modulo)
            .join(', ');
        const ok = confirm(
            `Se retirarán calendarios de ${nombre} en ${this.getMonthName(this.selectedMonth)} ${this.selectedYear}: ${etiquetas}. También se eliminarán los turnos de esos calendarios en el mes. ¿Desea continuar?`,
        );
        if (!ok) {
            return;
        }
        this.retirandoCalendariosPorAgente[agenteId] = true;
        try {
            for (const modulo of modulos) {
                await firstValueFrom(
                    this.asignacionesCalendarioService.desasignarPorMes(agenteId, modulo, this.selectedYear, this.selectedMonth, {
                        eliminarBase: false,
                        resetHistorico: false,
                    }),
                );
            }
            this.cargarReglasCalendario();
            this.cargarAsignaciones();
            this.cargarNotificacionesVencimiento();
            this.refrescarAdvertenciasPertenencia();
        } catch {
            alert('No se pudieron retirar todos los calendarios del operador.');
        } finally {
            this.retirandoCalendariosPorAgente[agenteId] = false;
        }
    }

    private refrescarAdvertenciasPertenencia(): void {
        const operadoresIds = Object.keys(this.operadoresSeleccionadosModulos)
            .filter((id) => this.operadoresSeleccionadosModulos[Number(id)])
            .map(Number);
        this.advertenciasPertenenciaModulos = this.getNotificacionesPertenencia(operadoresIds);
    }

    getTotalOperadoresSeleccionados(): number {
        return Object.values(this.operadoresSeleccionadosModulos).filter(Boolean).length;
    }

    getTotalCalendariosSeleccionados(): number {
        return Object.values(this.calendariosSeleccionadosModulos).filter(Boolean).length;
    }

    seleccionarTodosOperadores(): void {
        for (const agente of this.getOperadoresParaAsignarModulos()) {
            this.operadoresSeleccionadosModulos[agente.id] = true;
        }
    }

    limpiarSeleccionOperadores(): void {
        this.operadoresSeleccionadosModulos = {};
    }

    private getNotificacionesPertenencia(operadoresIds: number[]): Array<{ agenteId: number; mensaje: string }> {
        const avisos: Array<{ agenteId: number; mensaje: string }> = [];
        const modulosNoBase = this.calendarModules
            .map((m) => m.key)
            .filter((k) => k !== DEFAULT_CALENDAR_MODULE);
        for (const agenteId of operadoresIds) {
            const agente = this.agentes.find((a) => a.id === agenteId);
            const nombre = agente ? `${agente.nombre} ${agente.apellido || ''}`.trim() : `Operador #${agenteId}`;
            const existentes = this.reglasCalendarioTodos
                .filter((r) => r.agente_id === agenteId && modulosNoBase.includes(r.modulo_calendario))
                .map((r) => this.calendarModules.find((m) => m.key === r.modulo_calendario)?.label || r.modulo_calendario);
            const unicos = [...new Set(existentes)];
            if (unicos.length) {
                avisos.push({
                    agenteId,
                    mensaje: `${nombre} ya pertenece a: ${unicos.join(', ')}`,
                });
            }
        }
        return avisos;
    }

    async guardarAsignacionModulos(): Promise<void> {
        const operadoresIds = Object.keys(this.operadoresSeleccionadosModulos)
            .filter((id) => this.operadoresSeleccionadosModulos[Number(id)])
            .map(Number);

        const calendarios = Object.keys(this.calendariosSeleccionadosModulos)
            .filter((key) => this.calendariosSeleccionadosModulos[key]) as CalendarModule[];

        if (!operadoresIds.length) {
            alert('Seleccione al menos un operador.');
            return;
        }

        if (!calendarios.length) {
            alert('Seleccione al menos un calendario.');
            return;
        }
        this.notificacionesModulos = [];
        this.advertenciasPertenenciaModulos = this.getNotificacionesPertenencia(operadoresIds);
        this.pasoAsignarModulos = 'detalle';
        this.modulosMesSeleccionadoDetalle = null;
        this.modulosMesAsignadoConfirmado = null;
        this.modulosDiasSeleccionados = {};
        this.modulosTurnoSeleccionadoPorCalendario = {};
        for (const modulo of calendarios) {
            this.modulosTurnoSeleccionadoPorCalendario[modulo] = null;
        }
    }

    volverSeleccionModulos(): void {
        this.pasoAsignarModulos = 'seleccion';
        this.modulosMesSeleccionadoDetalle = null;
        this.modulosMesAsignadoConfirmado = null;
        this.modulosDiasSeleccionados = {};
    }

    getCalendariosSeleccionadosModulos(): CalendarModule[] {
        return Object.keys(this.calendariosSeleccionadosModulos)
            .filter((key) => this.calendariosSeleccionadosModulos[key]) as CalendarModule[];
    }

    seleccionarMesDetalleModulos(mes: number): void {
        this.modulosMesSeleccionadoDetalle = mes;
        this.modulosDiasSeleccionados = {};
    }

    getDiasMesDetalleModulos(): number[] {
        const mes = this.modulosMesSeleccionadoDetalle;
        if (!mes) return [];
        return this.getDaysInMonth(mes);
    }

    private getDiaModuloKey(modulo: CalendarModule, dia: number): string {
        return `${modulo}-${dia}`;
    }

    toggleDiaModulo(modulo: CalendarModule, dia: number): void {
        const key = this.getDiaModuloKey(modulo, dia);
        this.modulosDiasSeleccionados[key] = !this.modulosDiasSeleccionados[key];
    }

    isDiaModuloSeleccionado(modulo: CalendarModule, dia: number): boolean {
        return !!this.modulosDiasSeleccionados[this.getDiaModuloKey(modulo, dia)];
    }

    getDiasSeleccionadosPorModulo(modulo: CalendarModule): number[] {
        return this.getDiasMesDetalleModulos().filter((dia) => this.isDiaModuloSeleccionado(modulo, dia));
    }

    limpiarDiasModulo(modulo: CalendarModule): void {
        for (const dia of this.getDiasMesDetalleModulos()) {
            delete this.modulosDiasSeleccionados[this.getDiaModuloKey(modulo, dia)];
        }
    }

    getTurnosPorModulo(modulo: CalendarModule): Turno[] {
        const listaModulo = this.turnosPorModulo[modulo];
        const tieneListaModulo = Array.isArray(listaModulo) && listaModulo.length > 0;
        const todos = tieneListaModulo ? listaModulo : Object.values(this.turnosPorId);
        return todos
            .filter((t) => (tieneListaModulo || t.modulo_calendario === modulo) && (modulo === 'supervisores' || t.codigo !== 'V'))
            .sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
    }

    isModoMultipleNoPermitido(): boolean {
        return this.activeModule === 'vacaciones' || this.activeModule === 'sobretiempos';
    }

    onModoAsignacionMultipleChange(mode: 'simple' | 'doble'): void {
        if (this.isModoMultipleNoPermitido() && mode !== 'simple') {
            alert('En Vacaciones y Sobretiempos no está permitida la asignación múltiple.');
            this.modoAsignacionMultiple = 'simple';
            this.turnosRapidosSeleccionados = [];
            return;
        }
        this.modoAsignacionMultiple = mode;
        this.precargarTurnosSeleccionRapida();
        this.invalidateViewMemoCaches();
        const max = this.getMaxTurnosSeleccionados();
        if (this.turnosRapidosSeleccionados.length > max) {
            this.turnosRapidosSeleccionados = this.turnosRapidosSeleccionados.slice(0, max);
        }
    }

    private getMaxTurnosSeleccionados(): number {
        if (this.modoAsignacionMultiple === 'doble') return 2;
        return 1;
    }

    private getModulosDisponiblesSeleccionRapida(): CalendarModule[] {
        if (
            this.mostrarPanelTipoAsignacion
            && !this.esModuloEspecialTipoAsignacion(this.moduloSeleccionRapidaTipoAsignacion)
        ) {
            return [this.moduloSeleccionRapidaTipoAsignacion || DEFAULT_CALENDAR_MODULE];
        }
        if (this.modoAsignacionMultiple !== 'simple' && this.activeModule === DEFAULT_CALENDAR_MODULE) {
            return [this.moduloSeleccionRapidaTipoAsignacion || DEFAULT_CALENDAR_MODULE];
        }
        return [this.activeModule];
    }

    getTurnosActivosTipoAsignacion(): Array<{ turno: Turno; modulo: CalendarModule; key: string }> {
        const modulos = this.getModulosDisponiblesSeleccionRapida();
        const cacheKey = [
            this.activeModule,
            this.modoAsignacionMultiple,
            this.moduloSeleccionRapidaTipoAsignacion,
            modulos.join(','),
            ...modulos.map((modulo) => `${modulo}:${(this.turnosPorModulo[modulo] || []).length}`),
            this.turnos.length,
            Object.keys(this.turnosPorId).length,
        ].join('|');
        if (this.turnosActivosTipoAsignacionCacheKey === cacheKey) {
            return this.turnosActivosTipoAsignacionCacheData;
        }

        const items: Array<{ turno: Turno; modulo: CalendarModule; key: string }> = [];
        for (const modulo of modulos) {
            const lista = this.getTurnosPorModulo(modulo);
            for (const turno of lista) {
                items.push({
                    turno,
                    modulo,
                    key: `${modulo}-${turno.id}`,
                });
            }
        }
        this.turnosActivosTipoAsignacionCacheKey = cacheKey;
        this.turnosActivosTipoAsignacionCacheData = items;
        return items;
    }

    getTurnosRapidosSeleccionadosDetalle(): Array<{
        key: string;
        codigo: string;
        color: string;
        textColor: string;
        title: string;
    }> {
        return this.turnosRapidosSeleccionados
            .map((item) => {
                const modulo = item.modulo;
                const turnoId = Number(item.turnoId || 0);
                if (!turnoId) {
                    return null;
                }
                const codigo = this.getTurnoCodigoDisplay(turnoId, modulo) || this.getTurnoCodigoDisplay(turnoId) || '—';
                const color = this.getTurnoColor(turnoId, modulo) || '#e2e8f0';
                return {
                    key: `${modulo}-${turnoId}`,
                    codigo,
                    color,
                    textColor: this.getContrastText(color),
                    title: codigo,
                };
            })
            .filter((item): item is {
                key: string;
                codigo: string;
                color: string;
                textColor: string;
                title: string;
            } => !!item);
    }

    limpiarTurnosRapidosSeleccionados(): void {
        this.turnosRapidosSeleccionados = [];
        this.invalidateViewMemoCaches();
    }

    getCalendarModulesVisiblesTipoAsignacion(): Array<{ key: CalendarModule; label: string; code: string; color?: string }> {
        if (this.modoAsignacionMultiple === 'simple') {
            return this.calendarModules;
        }
        return this.calendarModules.filter((module) => module.key !== 'vacaciones');
    }

    seleccionarTurnoRapido(turno: Turno, modulo: CalendarModule): void {
        const turnoId = Number(turno?.id || 0);
        if (!turnoId) {
            return;
        }
        if (this.activeModule === 'vacaciones' && this.modoAsignacionMultiple !== 'simple') {
            alert('En Vacaciones no está permitida la asignación múltiple.');
            this.modoAsignacionMultiple = 'simple';
            this.turnosRapidosSeleccionados = [];
            return;
        }
        const idx = this.turnosRapidosSeleccionados.findIndex((item) => item.turnoId === turnoId && item.modulo === modulo);
        if (idx >= 0) {
            this.turnosRapidosSeleccionados.splice(idx, 1);
            this.invalidateViewMemoCaches();
            return;
        }
        if (this.modoAsignacionMultiple === 'simple') {
            this.turnosRapidosSeleccionados = [{ turnoId, modulo }];
            this.invalidateViewMemoCaches();
            return;
        }
        const idxModulo = this.turnosRapidosSeleccionados.findIndex((item) => item.modulo === modulo);
        if (idxModulo >= 0) {
            this.turnosRapidosSeleccionados[idxModulo] = { turnoId, modulo };
            this.invalidateViewMemoCaches();
            return;
        }
        const max = this.getMaxTurnosSeleccionados();
        if (this.turnosRapidosSeleccionados.length >= max) {
            alert(`Máximo ${max} turnos seleccionados (bicolor).`);
            return;
        }
        this.turnosRapidosSeleccionados.push({ turnoId, modulo });
        this.invalidateViewMemoCaches();
    }

    isTurnoRapidoSeleccionado(turnoId: number, modulo: CalendarModule): boolean {
        return this.turnosRapidosSeleccionados.some((item) => item.turnoId === turnoId && item.modulo === modulo);
    }

    getModuloTurnoCodigo(modulo: CalendarModule): string {
        return this.calendarModules.find((item) => item.key === modulo)?.code || modulo;
    }

    private async asignarTurnoRapidoDesdeBarra(agenteId: number, dia: number): Promise<void> {
        if (!this.turnosRapidosSeleccionados.length) {
            return;
        }
        if (this.activeModule === 'vacaciones' && this.modoAsignacionMultiple !== 'simple') {
            alert('En Vacaciones no está permitida la asignación múltiple.');
            return;
        }
        const objetivoPorModulo = new Map<CalendarModule, number>();
        for (const item of this.turnosRapidosSeleccionados) {
            if (item.modulo === 'vacaciones') {
                continue;
            }
            objetivoPorModulo.set(item.modulo, item.turnoId);
        }
        if (!objetivoPorModulo.size) {
            return;
        }
        const anio = this.selectedYear;
        const mes = this.selectedMonth;
        if (
            this.excedeLimiteBicolorEnObjetivos(
                [{ agenteId, dia }],
                anio,
                mes,
                Array.from(objetivoPorModulo.keys()),
            )
        ) {
            alert('Máximo 2 turnos por celda (bicolor). Limpie una asignación antes de agregar otra.');
            return;
        }
        const key = `${agenteId}-${anio}-${mes}-${dia}`;
        this.registrarAnimacionPendiente([key], anio, mes);
        this.guardandoModalDia = true;
        try {
            const payload = Array.from(objetivoPorModulo.entries()).map(([modulo, turnoId]) => ({
                agente_id: agenteId,
                anio,
                mes,
                dia,
                turno_id: turnoId,
                modulo_calendario: modulo,
            }));
            const responseBulk = await this.bulkAsignarSinLimite(payload);
            const errores = this.getErroresBulk(responseBulk);
            const warnings = this.getWarningsBulk(responseBulk);
            this.mostrarAdvertenciasCoexistencia(warnings);
            if (errores.length) {
                const detalle = errores.slice(0, 2)
                    .map((e) => `${e?.modulo_calendario || 'modulo'}: ${e?.error || 'error'}`)
                    .join(' | ');
                alert(`No se pudo asignar el turno rápido en ${errores.length} módulo(s). ${detalle}`);
                this.cargarAsignaciones();
                return;
            }
            this.cargarAsignaciones();
        } catch {
            alert('No se pudo aplicar la asignación rápida en el día seleccionado.');
            this.cargarAsignaciones();
        } finally {
            this.guardandoModalDia = false;
        }
    }

    private getHorasSobretiempoPorTipo(): { inicio: string; fin: string } {
        if (this.modulosTipoSobretiempo === 'extra') {
            return { inicio: '19:00', fin: '21:00' };
        }
        if (this.modulosTipoSobretiempo === 'nocturna') {
            return { inicio: '22:00', fin: '00:00' };
        }
        return { inicio: '18:00', fin: '20:00' };
    }

    async confirmarAsignacionModulosDetalle(): Promise<void> {
        const operadoresIds = Object.keys(this.operadoresSeleccionadosModulos)
            .filter((id) => this.operadoresSeleccionadosModulos[Number(id)])
            .map(Number);
        const calendarios = this.getCalendariosSeleccionadosModulos();
        const mes = this.modulosMesSeleccionadoDetalle;

        if (!mes) {
            alert('Seleccione un mes antes de continuar.');
            return;
        }
        if (!operadoresIds.length || !calendarios.length) {
            alert('Debe seleccionar operadores y calendarios.');
            return;
        }

        const diasGlobalesRaw: number[] = [];
        for (const modulo of calendarios) {
            const diasModulo = this.getDiasSeleccionadosPorModulo(modulo);
            for (const dia of diasModulo) {
                diasGlobalesRaw.push(dia);
            }
        }
        const diasGlobales = Array.from(new Set<number>(diasGlobalesRaw)).sort((a: number, b: number) => a - b);
        const incluyeCalendarioDefault = calendarios.includes(DEFAULT_CALENDAR_MODULE);

        for (const modulo of calendarios) {
            const diasSeleccionadosModulo = this.getDiasSeleccionadosPorModulo(modulo);
            const dias = diasSeleccionadosModulo.length ? diasSeleccionadosModulo : diasGlobales;
            if (!dias.length) {
                continue;
            }
            if (modulo !== 'sobretiempos' && !this.modulosTurnoSeleccionadoPorCalendario[modulo]) {
                const label = this.calendarModules.find((m) => m.key === modulo)?.label || modulo;
                alert(`Seleccione un turno para ${label}.`);
                return;
            }
        }

        this.guardandoAsignacionModulos = true;
        const mensajes: string[] = [];
        try {
            const y = this.selectedYear;
            const mesStr = String(mes).padStart(2, '0');
            const diasMes = new Date(y, mes, 0).getDate();
            const fechaInicio = `${y}-${mesStr}-01`;
            const fechaFin = `${y}-${mesStr}-${String(diasMes).padStart(2, '0')}`;

            for (const agenteId of operadoresIds) {
                const agente = this.agentes.find((a) => a.id === agenteId);
                const nombreAgente = agente ? `${agente.nombre} ${agente.apellido || ''}`.trim() : `Operador #${agenteId}`;

                for (const modulo of calendarios) {
                    if (modulo !== DEFAULT_CALENDAR_MODULE) {
                        for (let m = 1; m <= 12; m++) {
                            if (m === mes) continue;
                            try {
                                await firstValueFrom(
                                    this.asignacionesCalendarioService.desasignarPorMes(agenteId, modulo, y, m, {
                                        eliminarBase: false,
                                        resetHistorico: false,
                                    }),
                                );
                            } catch {
                            }
                        }

                        try {
                            await firstValueFrom(
                                this.asignacionesCalendarioService.desasignarPorMes(agenteId, modulo, y, mes, {
                                    eliminarBase: false,
                                    resetHistorico: false,
                                }),
                            );
                        } catch {
                        }
                    }

                    const diasSeleccionadosModulo = this.getDiasSeleccionadosPorModulo(modulo);
                    const dias = diasSeleccionadosModulo.length ? diasSeleccionadosModulo : diasGlobales;
                    if (!dias.length) {
                        continue;
                    }

                    if (modulo !== DEFAULT_CALENDAR_MODULE) {
                        const payload = {
                            agente_id: agenteId,
                            modulo_calendario: modulo,
                            clase_turno: '4-2' as ShiftClass,
                            fecha_inicio: fechaInicio,
                            fecha_fin: fechaFin,
                        };
                        await firstValueFrom(this.asignacionesCalendarioService.create(payload));
                    }

                    if (modulo === 'sobretiempos') {
                        const horas = this.getHorasSobretiempoPorTipo();
                        for (const dia of dias) {
                            await firstValueFrom(
                                this.asignacionesService.asignarSobretiempo(
                                    agenteId,
                                    y,
                                    mes,
                                    dia,
                                    horas.inicio,
                                    horas.fin,
                                ),
                            );
                        }
                    } else {
                        const turnoId = this.modulosTurnoSeleccionadoPorCalendario[modulo] ?? null;
                        if (!turnoId) {
                            continue;
                        }
                        const payloadDias: any[] = [];
                        for (const dia of dias) {
                            payloadDias.push({
                                agente_id: agenteId,
                                anio: y,
                                mes,
                                dia,
                                turno_id: turnoId,
                                modulo_calendario: modulo,
                            });
                            if (modulo !== DEFAULT_CALENDAR_MODULE) {
                                if (!incluyeCalendarioDefault) {
                                    payloadDias.push({
                                        agente_id: agenteId,
                                        anio: y,
                                        mes,
                                        dia,
                                        turno_id: null,
                                        modulo_calendario: DEFAULT_CALENDAR_MODULE,
                                    });
                                }
                            }
                        }
                        await firstValueFrom(this.asignacionesService.bulkAsignarTurnos(payloadDias));
                    }

                    const moduloLabel = this.calendarModules.find((m) => m.key === modulo)?.label || modulo;
                    mensajes.push(`${nombreAgente} asignado a ${moduloLabel} (${this.getMonthName(mes)})`);
                }
            }

            this.notificacionesModulos = mensajes.length ? mensajes : ['No se registraron días seleccionados.'];
            this.cargarReglasCalendario();
            this.cargarNotificacionesVencimiento();
            this.cargarAsignaciones();
            this.cargarMarcadoresSobretiempo();
            this.modulosMesAsignadoConfirmado = mes;
            this.modulosDiasSeleccionados = {};
        } catch {
            alert('Error al guardar asignaciones por calendario.');
        } finally {
            this.guardandoAsignacionModulos = false;
        }
    }

    async cargarAsignacionesPorAgente(agenteId: number): Promise<void> {
        try {
            const data = await firstValueFrom(this.asignacionesCalendarioService.getByAgente(agenteId));
            this.asignacionesPorAgenteModulos[agenteId] = data;
        } catch {
            this.asignacionesPorAgenteModulos[agenteId] = [];
        }
    }

    getModulosAgenteEnMes(agenteId: number, mes: number): CalendarModule[] {
        const anio = this.selectedYear;
        const inicioMes = `${anio}-${String(mes).padStart(2, '0')}-01`;
        const finMes = `${anio}-${String(mes).padStart(2, '0')}-${String(new Date(anio, mes, 0).getDate()).padStart(2, '0')}`;

        const reglas = (this.asignacionesPorAgenteModulos[agenteId] || []).filter(
            (regla) => regla.fecha_inicio <= finMes && regla.fecha_fin >= inicioMes
        );

        const modulos = Array.from(new Set(reglas.map((r) => r.modulo_calendario)));
        if (!modulos.includes('turnos')) {
            const inicioAnio = `${anio}-01-01`;
            const finAnio = `${anio}-12-31`;
            const tieneTurnosEnAnio = (this.asignacionesPorAgenteModulos[agenteId] || []).some(
                (regla) =>
                    regla.modulo_calendario === 'turnos' &&
                    regla.fecha_inicio <= finAnio &&
                    regla.fecha_fin >= inicioAnio
            );
            if (tieneTurnosEnAnio) {
                modulos.push('turnos');
            }
        }

        return modulos;
    }

    getModuloBadge(modulo: CalendarModule): { label: string; color: string } | null {
        const found = this.calendarModules.find((m) => m.key === modulo);
        if (!found) return null;
        return { label: found.label, color: this.getModuloThemeColor(modulo) };
    }

    private getModuloThemeColor(modulo: CalendarModule): string {
        const fromConfig = this.calendarModules.find((m) => m.key === modulo)?.color;
        return (fromConfig || '#64748b').trim();
    }

    cargarNotificacionesVencimiento(): void {
        const hoy = new Date();
        const tresDiasEnMs = 3 * 24 * 60 * 60 * 1000;
        const notificaciones: Array<{
            agente: Agente;
            modulo: string;
            fechaFin: string;
            diasRestantes: number;
        }> = [];

        for (const agente of this.agentes) {
            const reglas = this.reglasCalendarioTodos.filter(
                (r) => r.agente_id === agente.id && r.activo
            );

            for (const regla of reglas) {
                const fechaFin = new Date(`${regla.fecha_fin}T23:59:59`);
                const diffMs = fechaFin.getTime() - hoy.getTime();
                const diasRestantes = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
                if (diasRestantes >= 0 && diasRestantes <= 3) {
                    const moduloLabel = this.calendarModules.find((m) => m.key === regla.modulo_calendario)?.label || regla.modulo_calendario;
                    notificaciones.push({
                        agente,
                        modulo: moduloLabel,
                        fechaFin: regla.fecha_fin,
                        diasRestantes,
                    });
                }
            }
        }
        notificaciones.sort((a, b) => a.diasRestantes - b.diasRestantes);
        this.notificacionesProximoVencimiento = notificaciones;
    }

    get calendarioEstaVacio(): boolean {
        if (this.activeModule !== 'turnos') {
            return false;
        }
        return Object.keys(this.asignaciones).length === 0 && this.agentes.length > 0;
    }

    get tieneReglasCalendarioActivas(): boolean {
        return this.reglasCalendario.length > 0;
    }

    private detectarCalendarioVacio(): void {
        return;
    }

    abrirModalCrearCalendario(): void {
        if (this.esModuloSoloVisualizacion) {
            alert('En este módulo solo se permite visualización de métricas.');
            return;
        }
        this.cerrarIndicadores();
        if (this.agentes.length === 0) {
            alert('No hay operadores disponibles. Primero cree operadores desde el módulo de Operadores.');
            return;
        }
        this.pasoActualCreacion = 1;
        this.operadoresSeleccionadosCreacion = {};
        this.turnosAsignadosTemporales = {};
        this.wizardScopeCreacion = 'mensual';
        this.wizardModoCreacionAnual = 'manual';
        this.wizardMesObjetivo = this.selectedMonth;
        this.wizardMesDesplegado = this.selectedMonth;
        this.wizardMesVista = this.selectedMonth;
        this.wizardDiasSeleccionados = new Set();
        this.wizardCeldasSeleccionadasPaso3 = new Set();
        this.wizardPaso3CambiosOriginales = {};
        this.wizardTurnoAsignar = null;
        this.wizardDiasSeleccionados42 = new Set();
        this.wizardDiasSeleccionados52 = new Set();
        this.wizardTurnoAsignar42 = null;
        this.wizardTurnoAsignar52 = null;
        this.wizardOperadoresModulo.bitacora = {};
        this.wizardOperadoresModulo.reclamos_en_linea = {};
        this.wizardOperadoresModulo.servicios_en_linea = {};
        this.wizardReglasTurnoModulo = [];
        this.wizardReglaTurnoCodigo = '';
        this.wizardReglaModulosDestino = {
            bitacora: true,
            reclamos_en_linea: false,
            servicios_en_linea: false,
        };
        this.wizardReglaOperadores = {};
        this.resetMesesReglasWizard();
        this.wizardCompactView = false;
        this.wizardIncluirSupervisoresTurnos = false;
        this.wizardModuloObjetivoPaso3 = DEFAULT_CALENDAR_MODULE;
        this.wizardOperadorTurnosId = null;
        this.wizardGuardandoTurnosOperador = false;
        this.wizardCargandoTurnosOperador = false;
        this.wizardTurnosGuardadosPorOperador = {};
        this.wizardPreviewGenerando = false;
        this.wizardPreviewAprobada = false;
        this.wizardPreviewDesactualizada = false;
        this.wizardPreviewResumen = null;
        void this.precargarTurnosOperadoresWizard();
        this.mostrandoModalCrearCalendario = true;
    }

    cerrarModalCrearCalendario(): void {
        this.mostrandoModalCrearCalendario = false;
        this.pasoActualCreacion = 1;
    }


    puedeAvanzarPaso(): boolean {
        switch (this.pasoActualCreacion) {
            case 1:
                return this.getOperadoresSeleccionadosCreacion().length > 0;
            case 2:
                return this.wizardScopeCreacion === 'anual' || !!this.wizardMesObjetivo;
            default:
                return false;
        }
    }

    avanzarPaso(): void {
        if (this.puedeAvanzarPaso() && this.pasoActualCreacion < 3) {
            if (this.pasoActualCreacion === 2) {
                this.wizardMesVista = this.wizardScopeCreacion === 'mensual'
                    ? (this.wizardMesObjetivo || this.selectedMonth)
                    : 1;
                this.wizardDiasSeleccionados = new Set();
            }
            this.pasoActualCreacion++;
        }
    }

    retrocederPaso(): void {
        if (this.pasoActualCreacion > 1) {
            this.pasoActualCreacion--;
        }
    }

    getOperadoresSeleccionadosCreacion(): number[] {
        return this.agentes
            .filter((agente) => agente.activo && !this.esSupervisorAgente(agente.id))
            .map((agente) => agente.id);
    }

    onWizardScopeChange(scope: 'mensual' | 'anual'): void {
        this.wizardScopeCreacion = scope;
        if (scope === 'mensual' && !this.wizardMesObjetivo) {
            this.wizardMesObjetivo = this.selectedMonth;
            this.wizardMesDesplegado = this.selectedMonth;
        }
        if (scope === 'anual') {
            this.wizardMesObjetivo = null;
            this.wizardMesDesplegado = null;
            this.wizardMesVista = 1;
        }
        this.wizardReglaOperadores = {};
        this.resetMesesReglasWizard();
        this.invalidarVistaPreviaWizard();
    }

    onWizardModoCreacionAnualChange(modo: 'manual' | 'automatica'): void {
        this.wizardModoCreacionAnual = modo;
        this.invalidarVistaPreviaWizard();
    }

    onWizardMesObjetivoChange(mes: number): void {
        const value = Math.max(1, Math.min(12, Math.trunc(Number(mes) || this.selectedMonth)));
        this.wizardMesObjetivo = value;
        this.wizardMesDesplegado = value;
        this.wizardMesVista = value;
        this.wizardDiasSeleccionados = new Set();
        this.resetMesesReglasWizard();
        this.invalidarVistaPreviaWizard();
    }

    getOperadoresTurnosWizard(): Agente[] {
        return this.agentes
            .filter((agente) => {
                if (!agente.activo) return false;
                if (this.wizardIncluirSupervisoresTurnos) return this.esSupervisorAgente(agente.id);
                return !this.esSupervisorAgente(agente.id);
            })
            .sort((a, b) => `${a.nombre} ${a.apellido || ''}`.localeCompare(`${b.nombre} ${b.apellido || ''}`));
    }

    getWizardModulosPaso3(): Array<{ key: CalendarModule; label: string }> {
        return this.calendarModulesVisibles;
    }

    getWizardModuloObjetivo(): CalendarModule {
        if (this.wizardModuloObjetivoPaso3 === DEFAULT_CALENDAR_MODULE && this.wizardIncluirSupervisoresTurnos) {
            return 'supervisores' as CalendarModule;
        }
        return this.wizardModuloObjetivoPaso3;
    }

    onWizardModuloObjetivoPaso3Change(modulo: CalendarModule): void {
        this.wizardModuloObjetivoPaso3 = modulo;
        if (modulo !== DEFAULT_CALENDAR_MODULE) {
            this.wizardIncluirSupervisoresTurnos = false;
        }
        const moduloObjetivo = this.getWizardModuloObjetivo();
        this.cargarTurnosModuloWizard(moduloObjetivo);
        this.wizardTurnoAsignar = null;
        this.turnosAsignadosTemporales = {};
        this.wizardCeldasSeleccionadasPaso3 = new Set();
        this.wizardPaso3CambiosOriginales = {};
        void this.precargarTurnosOperadoresWizard();
        this.invalidarVistaPreviaWizard();
    }

    onWizardIncluirSupervisoresChange(): void {
        if (this.wizardModuloObjetivoPaso3 !== DEFAULT_CALENDAR_MODULE) {
            this.wizardIncluirSupervisoresTurnos = false;
            return;
        }
        const moduloObjetivo = this.getWizardModuloObjetivo();
        this.cargarTurnosModuloWizard(moduloObjetivo);
        this.wizardTurnoAsignar = null;
        this.turnosAsignadosTemporales = {};
        this.wizardCeldasSeleccionadasPaso3 = new Set();
        this.wizardPaso3CambiosOriginales = {};
        void this.precargarTurnosOperadoresWizard();
        this.invalidarVistaPreviaWizard();
    }

    onWizardOperadorTurnosChange(): void {
        this.resetWizardDiasSeleccionados();
        this.wizardCeldasSeleccionadasPaso3 = new Set();
        this.wizardPaso3CambiosOriginales = {};
    }

    private async precargarTurnosOperadoresWizard(): Promise<void> {
        const operadores = this.getOperadoresTurnosWizard();
        if (!operadores.length) return;
        this.wizardCargandoTurnosOperador = true;
        try {
            for (const operador of operadores) {
                await this.precargarTurnosOperadorWizard(operador.id);
            }
        } finally {
            this.wizardCargandoTurnosOperador = false;
        }
    }

    private async precargarTurnosOperadorWizard(operadorId: number): Promise<void> {
        if (!operadorId) return;
        const meses = this.getMesesObjetivoWizard();
        if (!meses.length) return;
        const moduloObjetivo = this.getWizardModuloObjetivo();
        try {
            for (const mes of meses) {
                const rows = await firstValueFrom(this.asignacionesService.getAsignaciones(this.selectedYear, mes, moduloObjetivo));
                for (const row of rows) {
                    if (Number(row?.agente_id) !== operadorId) continue;
                    const dia = Number(row?.dia);
                    if (!Number.isFinite(dia) || dia < 1) continue;
                    const key = this.getTurnoTemporalKey(operadorId, mes, dia);
                    if (this.turnosAsignadosTemporales[key] != null) continue;
                    const turnoId = Number(row?.turno_id || 0);
                    if (turnoId > 0) {
                        this.turnosAsignadosTemporales[key] = turnoId;
                    }
                }
                if (moduloObjetivo === 'supervisores') {
                    const rowsTurnos = await firstValueFrom(this.asignacionesService.getAsignaciones(this.selectedYear, mes, DEFAULT_CALENDAR_MODULE));
                    for (const row of rowsTurnos) {
                        if (Number(row?.agente_id) !== operadorId) continue;
                        const dia = Number(row?.dia);
                        if (!Number.isFinite(dia) || dia < 1) continue;
                        const key = this.getTurnoTemporalKey(operadorId, mes, dia);
                        if (this.turnosAsignadosTemporales[key] != null) continue;
                        const turnoId = Number(row?.turno_id || 0);
                        if (turnoId > 0) {
                            this.turnosAsignadosTemporales[key] = turnoId;
                        }
                    }
                }
            }
        } catch (err) {
            console.error('Error al precargar turnos del operador en wizard:', err);
        }
    }

    getMesesObjetivoWizard(): number[] {
        if (this.wizardScopeCreacion === 'mensual') {
            return this.wizardMesObjetivo ? [this.wizardMesObjetivo] : [];
        }
        return this.months;
    }

    getPrimerMesObjetivoWizard(): number {
        const meses = this.getMesesObjetivoWizard();
        return meses.length ? meses[0] : this.selectedMonth;
    }

    getUltimoMesObjetivoWizard(): number {
        const meses = this.getMesesObjetivoWizard();
        return meses.length ? meses[meses.length - 1] : this.selectedMonth;
    }

    private resetMesesReglasWizard(): void {
        const meses = this.getMesesObjetivoWizard();
        const next: Record<number, boolean> = {};
        for (const mes of meses) {
            next[mes] = true;
        }
        this.wizardMesesReglas = next;
    }

    getMesesAplicacionReglasWizard(): number[] {
        const meses = this.getMesesObjetivoWizard();
        if (this.wizardScopeCreacion === 'mensual') {
            return meses.length ? [meses[0]] : [];
        }
        return meses.filter((mes) => !!this.wizardMesesReglas[mes]);
    }

    toggleMesAplicacionReglasWizard(mes: number): void {
        if (this.wizardScopeCreacion !== 'anual') {
            return;
        }
        this.wizardMesesReglas[mes] = !this.wizardMesesReglas[mes];
        this.invalidarVistaPreviaWizard();
    }

    seleccionarTodosMesesAplicacionReglasWizard(): void {
        if (this.wizardScopeCreacion !== 'anual') {
            return;
        }
        for (const mes of this.getMesesObjetivoWizard()) {
            this.wizardMesesReglas[mes] = true;
        }
        this.invalidarVistaPreviaWizard();
    }

    limpiarMesesAplicacionReglasWizard(): void {
        if (this.wizardScopeCreacion !== 'anual') {
            return;
        }
        for (const mes of this.getMesesObjetivoWizard()) {
            this.wizardMesesReglas[mes] = false;
        }
        this.invalidarVistaPreviaWizard();
    }

    getMesesAplicacionReglasLabel(): string {
        const meses = this.getMesesAplicacionReglasWizard();
        if (!meses.length) {
            return 'Sin meses seleccionados';
        }
        return meses.map((mes) => this.getMonthName(mes)).join(', ');
    }

    private invalidarVistaPreviaWizard(): void {
        if (this.wizardPreviewResumen) {
            this.wizardPreviewDesactualizada = true;
        }
        this.wizardPreviewAprobada = false;
    }

    aprobarVistaPreviaWizard(): void {
        if (!this.wizardPreviewResumen || this.wizardPreviewDesactualizada) {
            return;
        }
        this.wizardPreviewAprobada = true;
    }

    onWizardCoberturaObjetivoChange(): void {
        const normalizar = (value: number): number => {
            const parsed = Math.trunc(Number(value) || 0);
            return Math.max(1, Math.min(99, parsed));
        };

        const laborables = normalizar(this.wizardCoberturaObjetivoLaborables);
        const finSemana = normalizar(this.wizardCoberturaObjetivoFinSemana);
        const cambio = laborables !== this.wizardCoberturaObjetivoLaborables
            || finSemana !== this.wizardCoberturaObjetivoFinSemana;

        this.wizardCoberturaObjetivoLaborables = laborables;
        this.wizardCoberturaObjetivoFinSemana = finSemana;

        if (cambio || this.wizardPreviewResumen) {
            this.invalidarVistaPreviaWizard();
        }
    }

    private getMinimoOperadoresPorModuloWizard(): number {
        return 5;
    }

    private getTurnosBasePlanificacionWizard(): Turno[] {
        return this.getTurnosPorModulo(DEFAULT_CALENDAR_MODULE)
            .filter((turno) => String(turno.codigo || '').toUpperCase() !== 'V');
    }

    private getSupervisoresActivosWizard(): number[] {
        return this.agentes
            .filter((agente) => agente.activo && this.esSupervisorAgente(agente.id))
            .map((agente) => agente.id)
            .sort((a, b) => a - b);
    }

    private getClaseTurnoSupervisorWizard(agenteId: number): ShiftClass {
        const claseManual = this.claseTurnoPorOperador[agenteId];
        if (claseManual === '4-2' || claseManual === '5-2') {
            return claseManual;
        }

        const regla = [...(this.reglasCalendarioTodos || []), ...(this.reglasCalendario || [])]
            .filter((item) => {
                if (Number(item?.agente_id) !== agenteId) return false;
                if (item?.activo === false) return false;
                return String(item?.modulo_calendario || '').trim().toLowerCase() === 'supervisores';
            })
            .sort((a, b) => String(b.fecha_inicio || '').localeCompare(String(a.fecha_inicio || '')))[0];

        return regla?.clase_turno === '5-2' ? '5-2' : '4-2';
    }

    private getClaseTurnoPlanificacionWizard(agenteId: number, modulo: CalendarModule): ShiftClass {
        if (modulo === 'supervisores') {
            return this.getClaseTurnoSupervisorWizard(agenteId);
        }
        return this.getClaseTurnoOperadorWizard(agenteId);
    }

    private getReglasCicloPorModuloWizard(agenteId: number, modulo: CalendarModule, clase: ShiftClass): AsignacionCalendario[] {
        return (this.reglasCalendarioTodos || [])
            .filter((regla) => {
                if (Number(regla?.agente_id) !== agenteId) return false;
                if (!regla?.activo) return false;
                if (regla.modulo_calendario !== modulo) return false;
                return (regla.clase_turno || '4-2') === clase;
            })
            .sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
    }

    private getFechaAnclaCicloEnColeccionWizard(regla: AsignacionCalendario, reglasAgenteClase: AsignacionCalendario[]): Date {
        let actual = regla;
        let huboCambio = true;

        while (huboCambio) {
            huboCambio = false;
            const inicioActual = this.parseDateOnly(actual.fecha_inicio);

            for (const candidata of reglasAgenteClase) {
                if (candidata.id === actual.id) {
                    continue;
                }

                const finCandidata = this.parseDateOnly(candidata.fecha_fin);
                const diaSiguiente = new Date(finCandidata);
                diaSiguiente.setDate(diaSiguiente.getDate() + 1);

                if (candidata.fecha_inicio < actual.fecha_inicio && diaSiguiente >= inicioActual) {
                    actual = candidata;
                    huboCambio = true;
                    break;
                }
            }
        }

        return this.parseDateOnly(actual.fecha_inicio);
    }

    private getAnclaDisponibilidadCicloWizard(
        agenteId: number,
        modulo: CalendarModule,
        clase: ShiftClass,
        inicioPeriodo: Date,
    ): { fechaAncla: Date; usarOffsetGrupo: boolean } {
        const reglas = this.getReglasCicloPorModuloWizard(agenteId, modulo, clase);
        if (!reglas.length) {
            return { fechaAncla: new Date(inicioPeriodo), usarOffsetGrupo: true };
        }

        const inicioISO = this.formatDateOnly(inicioPeriodo);
        const reglaActivaInicio = reglas
            .filter((regla) => regla.fecha_inicio <= inicioISO && regla.fecha_fin >= inicioISO)
            .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))[0] || null;

        if (reglaActivaInicio) {
            const fechaAncla = this.getFechaAnclaCicloEnColeccionWizard(reglaActivaInicio, reglas);
            return { fechaAncla, usarOffsetGrupo: false };
        }

        const reglaPrevia = reglas
            .filter((regla) => regla.fecha_fin < inicioISO)
            .sort((a, b) => b.fecha_fin.localeCompare(a.fecha_fin))[0] || null;

        if (reglaPrevia) {
            const fechaAncla = this.parseDateOnly(reglaPrevia.fecha_fin);
            fechaAncla.setDate(fechaAncla.getDate() + 1);
            return { fechaAncla, usarOffsetGrupo: false };
        }

        return { fechaAncla: new Date(inicioPeriodo), usarOffsetGrupo: true };
    }

    private getCoberturaObjetivoFranjaWizard(mes: number, dia: number, franja: FranjaHoraria, index: number): number {
        const dow = new Date(this.selectedYear, mes - 1, dia).getDay();
        const esFinSemana = dow === 0 || dow === 6;
        const objetivos = esFinSemana
            ? this.wizardCoberturaFranjasFinSemana
            : this.wizardCoberturaFranjasLaborables;
        const objetivo = Number(objetivos[index] || 0);
        if (objetivo > 0) {
            return objetivo;
        }

        const inicioFranja = String(franja?.hora_inicio || '').slice(0, 5);
        if (!esFinSemana && inicioFranja === '06:30') {
            return 11;
        }

        return 1;
    }

    private esDisponibleSegunCicloConGrupoWizard(
        agenteId: number,
        fecha: Date,
        grupoIds: number[],
        modulo: CalendarModule,
    ): boolean {
        const clase = this.getClaseTurnoPlanificacionWizard(agenteId, modulo);
        const inicioAnio = new Date(this.selectedYear, 0, 1);
        const operadoresClase = grupoIds
            .filter((id) => this.getClaseTurnoPlanificacionWizard(id, modulo) === clase)
            .sort((a, b) => a - b);
        const idx = Math.max(0, operadoresClase.indexOf(agenteId));

        const estadoAncla = this.getAnclaDisponibilidadCicloWizard(agenteId, modulo, clase, inicioAnio);
        const diffRaw = Math.floor((fecha.getTime() - estadoAncla.fechaAncla.getTime()) / 86400000);
        const diffDays = Math.max(0, diffRaw);

        if (clase === '4-2') {
            const ciclo = 6;
            const offset = estadoAncla.usarOffsetGrupo ? (idx * 2) % ciclo : 0;
            return ((diffDays + offset) % ciclo) < 4;
        }

        const ciclo = 7;
        const offset = estadoAncla.usarOffsetGrupo ? (idx * 3) % ciclo : 0;
        return ((diffDays + offset) % ciclo) < 5;
    }

    private getTurnoSupervisorPorCodigoWizard(codigoBase: string): Turno | null {
        const codigoNorm = this.normalizarCodigoTurnoWizard(codigoBase);
        if (!codigoNorm) return null;
        const turnosSupervisores = this.getTurnosPorModulo('supervisores');
        if (!turnosSupervisores.length) return null;

        const exacto = turnosSupervisores.find(
            (turno) => this.normalizarCodigoTurnoWizard(turno.codigo || '') === codigoNorm,
        );
        if (exacto) return exacto;

        const porPrefijo = turnosSupervisores.find((turno) => {
            const norm = this.normalizarCodigoTurnoWizard(turno.codigo || '');
            return norm.startsWith(codigoNorm) || codigoNorm.startsWith(norm);
        });
        if (porPrefijo) return porPrefijo;

        const inicial = codigoNorm.charAt(0);
        if (!inicial) return null;
        return turnosSupervisores.find(
            (turno) => this.normalizarCodigoTurnoWizard(turno.codigo || '').charAt(0) === inicial,
        ) || null;
    }

    private construirPlanSupervisoresAutomaticoAnualWizard(
        supervisoresIds: number[],
        mesesObjetivo: number[],
        anio: number,
    ): {
        payload: any[];
        asignaciones: number;
        advertencias: string[];
    } {
        const advertencias: string[] = [];
        const supervisores = Array.from(new Set(supervisoresIds)).sort((a, b) => a - b);
        if (!supervisores.length) {
            return {
                payload: [],
                asignaciones: 0,
                advertencias,
            };
        }

        const turnosSupervisores = this.getTurnosPorModulo('supervisores');
        if (!turnosSupervisores.length) {
            advertencias.push('No hay turnos configurados en el módulo de Supervisores para la generación automática.');
            return {
                payload: [],
                asignaciones: 0,
                advertencias,
            };
        }

        const turnoO = this.getTurnoSupervisorPorCodigoWizard('O');
        const turnoV = this.getTurnoSupervisorPorCodigoWizard('V');
        const turnoTrabajo = turnoO
            || turnosSupervisores.find((turno) => this.normalizarCodigoTurnoWizard(turno.codigo || '') !== 'V')
            || turnosSupervisores[0]
            || null;
        const turnoDescanso = turnoV
            || turnosSupervisores.find((turno) => turno.id !== turnoTrabajo?.id)
            || turnoTrabajo;

        if (!turnoTrabajo || !turnoDescanso) {
            advertencias.push('No se pudo determinar la pareja de turnos O/V para supervisores.');
            return {
                payload: [],
                asignaciones: 0,
                advertencias,
            };
        }

        if (!turnoO) {
            advertencias.push(`No se encontró un turno supervisor "O" exacto; se usará ${this.getCodigoTurnoVisual(turnoTrabajo.codigo) || 'el primer turno disponible'}.`);
        }
        if (!turnoV) {
            advertencias.push(`No se encontró un turno supervisor "V" exacto; se usará ${this.getCodigoTurnoVisual(turnoDescanso.codigo) || 'el turno alternativo disponible'}.`);
        }

        const payload: any[] = [];
        const inicioAnio = new Date(anio, 0, 1);
        const supervisorOffset = new Map<number, number>(
            supervisores.map((id, idx) => [id, idx]),
        );

        for (const mes of mesesObjetivo) {
            const diasMes = this.getDaysInMonth(mes);
            for (const dia of diasMes) {
                const fecha = new Date(anio, mes - 1, dia);
                const weekIndex = Math.floor((fecha.getTime() - inicioAnio.getTime()) / (7 * 86400000));
                for (const supervisorId of supervisores) {
                    const idx = supervisorOffset.get(supervisorId) ?? 0;
                    const semanaO = ((weekIndex + idx) % 2) === 0;
                    const disponible = this.esDisponibleSegunCicloConGrupoWizard(
                        supervisorId,
                        fecha,
                        supervisores,
                        'supervisores',
                    );
                    const enVacaciones = this.tieneVacacionesEnDia(supervisorId, anio, mes, dia);
                    const turnoId = (!enVacaciones && disponible && semanaO)
                        ? turnoTrabajo.id
                        : turnoDescanso.id;

                    payload.push({
                        agente_id: supervisorId,
                        anio,
                        mes,
                        dia,
                        turno_id: turnoId,
                        modulo_calendario: 'supervisores' as CalendarModule,
                    });
                }
            }
        }

        return {
            payload,
            asignaciones: payload.length,
            advertencias,
        };
    }

    private construirPlanTurnosBaseConCoberturaWizard(
        operadoresIds: number[],
        mesesObjetivo: number[],
        anio: number,
    ): {
        payload: any[];
        autocompletados: number;
        diasConObjetivoCumplido: number;
        totalDias: number;
        diasConFranjasSinCobertura: number;
        diasConCoberturaInsuficiente: number;
        advertencias: string[];
    } {
        const advertencias: string[] = [];
        const turnosBase = this.getTurnosBasePlanificacionWizard();
        if (!turnosBase.length) {
            advertencias.push('No hay turnos base configurados para cubrir el módulo de turnos.');
            return {
                payload: [],
                autocompletados: 0,
                diasConObjetivoCumplido: 0,
                totalDias: 0,
                diasConFranjasSinCobertura: 0,
                diasConCoberturaInsuficiente: 0,
                advertencias,
            };
        }

        const franjasActivas = (this.franjas || [])
            .filter((franja) => franja.activo !== false)
            .sort((a, b) => {
                const ordenA = Number.isFinite(Number(a.orden)) ? Number(a.orden) : 0;
                const ordenB = Number.isFinite(Number(b.orden)) ? Number(b.orden) : 0;
                if (ordenA !== ordenB) {
                    return ordenA - ordenB;
                }
                return a.id - b.id;
            });
        if (!franjasActivas.length) {
            advertencias.push('No hay franjas activas configuradas. Se validará únicamente cobertura por cantidad diaria.');
        }

        const turnosFinales: Record<string, number> = {};
        const keysManuales = new Set<string>();
        const cargaOperador: Record<number, number> = {};
        const usoTurno: Record<number, number> = {};
        for (const id of operadoresIds) {
            cargaOperador[id] = 0;
        }

        const obtenerTurno = (turnoId: number): Turno | null => {
            return this.getTurnoPorModuloId(turnoId, DEFAULT_CALENDAR_MODULE)
                || this.turnosPorId[turnoId]
                || turnosBase.find((turno) => turno.id === turnoId)
                || null;
        };

        const turnoCubreFranja = (turnoId: number, franja: FranjaHoraria): boolean => {
            const turno = obtenerTurno(turnoId);
            if (!turno?.hora_inicio || !turno?.hora_fin) {
                return false;
            }
            return this.turnoSolapaFranja(
                turno.hora_inicio,
                turno.hora_fin,
                franja.hora_inicio,
                franja.hora_fin,
            );
        };

        for (const mes of mesesObjetivo) {
            const diasMes = this.getDaysInMonth(mes);
            for (const dia of diasMes) {
                for (const agenteId of operadoresIds) {
                    const turnoId = this.getTurnoTemporal(agenteId, mes, dia);
                    if (!turnoId) {
                        continue;
                    }
                    const key = this.getTurnoTemporalKey(agenteId, mes, dia);
                    turnosFinales[key] = turnoId;
                    keysManuales.add(key);
                    cargaOperador[agenteId] = (cargaOperador[agenteId] || 0) + 1;
                    usoTurno[turnoId] = (usoTurno[turnoId] || 0) + 1;
                }
            }
        }

        let totalDias = 0;
        let diasConObjetivoCumplido = 0;
        let diasConCoberturaInsuficiente = 0;
        let diasConFranjasSinCobertura = 0;

        const ordenarCandidatos = (candidatos: number[], fecha: Date): number[] => {
            return [...candidatos].sort((a, b) => {
                const aDisponible = this.esDisponibleSegunCicloWizard(a, fecha) ? 0 : 1;
                const bDisponible = this.esDisponibleSegunCicloWizard(b, fecha) ? 0 : 1;
                if (aDisponible !== bDisponible) {
                    return aDisponible - bDisponible;
                }
                const cargaA = cargaOperador[a] || 0;
                const cargaB = cargaOperador[b] || 0;
                if (cargaA !== cargaB) {
                    return cargaA - cargaB;
                }
                return a - b;
            });
        };

        const calcularConteoFranjas = (asignadosDia: Set<number>, mes: number, dia: number): Map<number, number> => {
            const conteos = new Map<number, number>();
            for (const franja of franjasActivas) {
                let count = 0;
                for (const agenteId of asignadosDia) {
                    const key = this.getTurnoTemporalKey(agenteId, mes, dia);
                    const turnoId = turnosFinales[key];
                    if (!turnoId) {
                        continue;
                    }
                    if (turnoCubreFranja(turnoId, franja)) {
                        count += 1;
                    }
                }
                conteos.set(franja.id, count);
            }
            return conteos;
        };

        const escogerTurno = (
            conteoFranjas: Map<number, number>,
            franjasPrioritarias: FranjaHoraria[],
        ): number | null => {
            let mejorTurno: Turno | null = null;
            let mejorScore = Number.NEGATIVE_INFINITY;

            for (const turno of turnosBase) {
                const franjasCubiertas = franjasActivas.filter((franja) => turnoCubreFranja(turno.id, franja));
                if (
                    franjasPrioritarias.length > 0
                    && !franjasPrioritarias.some((franja) => franjasCubiertas.some((item) => item.id === franja.id))
                ) {
                    continue;
                }

                const scoreCobertura = franjasCubiertas.reduce((acc, franja) => {
                    const count = conteoFranjas.get(franja.id) || 0;
                    if (count === 0) {
                        return acc + 4;
                    }
                    return acc + (1 / (count + 1));
                }, 0);
                const penalizacionUso = (usoTurno[turno.id] || 0) * 0.05;
                const score = scoreCobertura - penalizacionUso;

                if (
                    score > mejorScore
                    || (
                        score === mejorScore
                        && (usoTurno[turno.id] || 0) < (mejorTurno ? (usoTurno[mejorTurno.id] || 0) : Number.MAX_SAFE_INTEGER)
                    )
                ) {
                    mejorScore = score;
                    mejorTurno = turno;
                }
            }

            if (mejorTurno) {
                return mejorTurno.id;
            }

            const fallback = [...turnosBase].sort((a, b) => {
                const usoA = usoTurno[a.id] || 0;
                const usoB = usoTurno[b.id] || 0;
                if (usoA !== usoB) {
                    return usoA - usoB;
                }
                return a.id - b.id;
            })[0];

            return fallback?.id ?? null;
        };

        for (const mes of mesesObjetivo) {
            const diasMes = this.getDaysInMonth(mes);
            for (const dia of diasMes) {
                totalDias += 1;
                const fecha = new Date(anio, mes - 1, dia);
                const objetivoDia = Math.min(
                    Math.max(1, this.getCoberturaObjetivoDiaWizard(mes, dia)),
                    operadoresIds.length,
                );

                const asignadosDia = new Set<number>();
                for (const agenteId of operadoresIds) {
                    const key = this.getTurnoTemporalKey(agenteId, mes, dia);
                    if (turnosFinales[key]) {
                        asignadosDia.add(agenteId);
                    }
                }

                const noDisponiblesVacaciones = new Set<number>(
                    operadoresIds.filter((agenteId) => this.tieneVacacionesEnDia(agenteId, anio, mes, dia)),
                );

                const obtenerDisponibles = (): number[] => {
                    return operadoresIds.filter(
                        (agenteId) => !asignadosDia.has(agenteId) && !noDisponiblesVacaciones.has(agenteId),
                    );
                };

                const objetivoFranjaDia = new Map<number, number>();
                for (let i = 0; i < franjasActivas.length; i++) {
                    const franja = franjasActivas[i];
                    const objetivo = Math.min(
                        Math.max(1, this.getCoberturaObjetivoFranjaWizard(mes, dia, franja, i)),
                        operadoresIds.length,
                    );
                    objetivoFranjaDia.set(franja.id, objetivo);
                }

                let conteoFranjas = calcularConteoFranjas(asignadosDia, mes, dia);

                for (const franja of franjasActivas) {
                    const objetivoFranja = objetivoFranjaDia.get(franja.id) || 1;
                    while (
                        (conteoFranjas.get(franja.id) || 0) < objetivoFranja
                        && asignadosDia.size < objetivoDia
                    ) {
                        const disponibles = ordenarCandidatos(obtenerDisponibles(), fecha);
                        if (!disponibles.length) {
                            break;
                        }
                        const agenteElegido = disponibles[0];
                        const turnoElegido = escogerTurno(conteoFranjas, [franja]);
                        if (!turnoElegido) {
                            break;
                        }

                        const key = this.getTurnoTemporalKey(agenteElegido, mes, dia);
                        turnosFinales[key] = turnoElegido;
                        asignadosDia.add(agenteElegido);
                        cargaOperador[agenteElegido] = (cargaOperador[agenteElegido] || 0) + 1;
                        usoTurno[turnoElegido] = (usoTurno[turnoElegido] || 0) + 1;
                        conteoFranjas = calcularConteoFranjas(asignadosDia, mes, dia);
                    }
                }

                while (asignadosDia.size < objetivoDia) {
                    const disponibles = ordenarCandidatos(obtenerDisponibles(), fecha);
                    if (!disponibles.length) {
                        break;
                    }
                    const agenteElegido = disponibles[0];
                    const franjasPriorizadas = [...franjasActivas].sort((a, b) => {
                        const countA = conteoFranjas.get(a.id) || 0;
                        const countB = conteoFranjas.get(b.id) || 0;
                        if (countA !== countB) {
                            return countA - countB;
                        }
                        return a.orden - b.orden;
                    });
                    const turnoElegido = escogerTurno(conteoFranjas, franjasPriorizadas);
                    if (!turnoElegido) {
                        break;
                    }

                    const key = this.getTurnoTemporalKey(agenteElegido, mes, dia);
                    turnosFinales[key] = turnoElegido;
                    asignadosDia.add(agenteElegido);
                    cargaOperador[agenteElegido] = (cargaOperador[agenteElegido] || 0) + 1;
                    usoTurno[turnoElegido] = (usoTurno[turnoElegido] || 0) + 1;
                    conteoFranjas = calcularConteoFranjas(asignadosDia, mes, dia);
                }

                for (const franja of franjasActivas) {
                    const objetivoFranja = objetivoFranjaDia.get(franja.id) || 1;
                    if ((conteoFranjas.get(franja.id) || 0) >= objetivoFranja) {
                        continue;
                    }
                    const turnoAlternativo = escogerTurno(conteoFranjas, [franja]);
                    if (!turnoAlternativo) {
                        continue;
                    }
                    const operadorReemplazo = Array.from(asignadosDia)
                        .sort((a, b) => {
                            const cargaA = cargaOperador[a] || 0;
                            const cargaB = cargaOperador[b] || 0;
                            if (cargaA !== cargaB) {
                                return cargaB - cargaA;
                            }
                            return b - a;
                        })
                        .find((agenteId) => {
                            const key = this.getTurnoTemporalKey(agenteId, mes, dia);
                            const turnoActual = turnosFinales[key];
                            if (!turnoActual) {
                                return false;
                            }
                            if (turnoActual === turnoAlternativo) {
                                return false;
                            }
                            return !turnoCubreFranja(turnoActual, franja);
                        });

                    if (!operadorReemplazo) {
                        continue;
                    }

                    const key = this.getTurnoTemporalKey(operadorReemplazo, mes, dia);
                    const turnoActual = turnosFinales[key];
                    if (!turnoActual) {
                        continue;
                    }
                    usoTurno[turnoActual] = Math.max(0, (usoTurno[turnoActual] || 0) - 1);
                    turnosFinales[key] = turnoAlternativo;
                    usoTurno[turnoAlternativo] = (usoTurno[turnoAlternativo] || 0) + 1;
                    conteoFranjas = calcularConteoFranjas(asignadosDia, mes, dia);
                }

                if (asignadosDia.size >= objetivoDia) {
                    diasConObjetivoCumplido += 1;
                } else {
                    diasConCoberturaInsuficiente += 1;
                }

                if (franjasActivas.length > 0) {
                    const hayFranjaSinCobertura = franjasActivas.some((franja) => {
                        const objetivoFranja = objetivoFranjaDia.get(franja.id) || 1;
                        return (conteoFranjas.get(franja.id) || 0) < objetivoFranja;
                    });
                    if (hayFranjaSinCobertura) {
                        diasConFranjasSinCobertura += 1;
                    }
                }
            }
        }

        const payload = Object.entries(turnosFinales)
            .map(([key, turnoId]) => {
                const [agenteIdStr, mesStr, diaStr] = key.split('-');
                const agenteId = Number(agenteIdStr);
                const mes = Number(mesStr);
                const dia = Number(diaStr);
                if (!Number.isFinite(agenteId) || !Number.isFinite(mes) || !Number.isFinite(dia) || !turnoId) {
                    return null;
                }
                return {
                    agente_id: agenteId,
                    anio,
                    mes,
                    dia,
                    turno_id: turnoId,
                    modulo_calendario: DEFAULT_CALENDAR_MODULE,
                };
            })
            .filter((row): row is {
                agente_id: number;
                anio: number;
                mes: number;
                dia: number;
                turno_id: number;
                modulo_calendario: CalendarModule;
            } => !!row)
            .sort((a, b) => (
                a.mes - b.mes
                || a.dia - b.dia
                || a.agente_id - b.agente_id
            ));

        const autocompletados = payload.filter((row) => {
            const key = this.getTurnoTemporalKey(row.agente_id, row.mes, row.dia);
            return !keysManuales.has(key);
        }).length;

        return {
            payload,
            autocompletados,
            diasConObjetivoCumplido,
            totalDias,
            diasConFranjasSinCobertura,
            diasConCoberturaInsuficiente,
            advertencias,
        };
    }

    private construirPlanModulosExtraMinimoWizard(
        operadoresIds: number[],
        mesesObjetivo: number[],
    ): {
        seleccionPorMes: Record<number, Partial<Record<CalendarModule, number[]>>>;
        ajustesAplicados: number;
        minimoObjetivo: number;
        distribucion: Array<{ modulo: CalendarModule; minimo: number; maximo: number; promedio: number }>;
        advertencias: string[];
    } {
        const advertencias: string[] = [];
        const seleccionPorMes: Record<number, Partial<Record<CalendarModule, number[]>>> = {};
        const modulosExtra = this.getModulosExtraWizard();
        const minimoBase = this.getMinimoOperadoresPorModuloWizard();
        const minimoObjetivo = Math.min(minimoBase, operadoresIds.length);
        if (operadoresIds.length < minimoBase) {
            advertencias.push(
                `Solo hay ${operadoresIds.length} operador(es) disponible(s); no es posible alcanzar el mínimo de ${minimoBase} por módulo.`,
            );
        }

        const seleccionManualPorModulo: Partial<Record<CalendarModule, number[]>> = {};
        for (const modulo of modulosExtra) {
            const permitidos = new Set(operadoresIds);
            seleccionManualPorModulo[modulo] = operadoresIds
                .filter((id) => permitidos.has(id) && this.isOperadorModuloWizard(modulo, id));
        }

        let ajustesAplicados = 0;
        for (const mes of mesesObjetivo) {
            const seleccionMes: Partial<Record<CalendarModule, number[]>> = {};
            const cargaMes: Record<number, number> = {};
            for (const operadorId of operadoresIds) {
                cargaMes[operadorId] = 0;
            }

            for (const modulo of modulosExtra) {
                const manual = [...(seleccionManualPorModulo[modulo] || [])];
                const setSeleccion = new Set<number>(manual);
                const objetivo = Math.min(
                    operadoresIds.length,
                    Math.max(minimoObjetivo, manual.length),
                );

                while (setSeleccion.size < objetivo) {
                    const candidato = operadoresIds
                        .filter((id) => !setSeleccion.has(id))
                        .sort((a, b) => {
                            const cargaA = cargaMes[a] || 0;
                            const cargaB = cargaMes[b] || 0;
                            if (cargaA !== cargaB) {
                                return cargaA - cargaB;
                            }
                            return a - b;
                        })[0];
                    if (!candidato) {
                        break;
                    }
                    setSeleccion.add(candidato);
                    ajustesAplicados += 1;
                }

                const seleccionFinal = Array.from(setSeleccion).sort((a, b) => {
                    const cargaA = cargaMes[a] || 0;
                    const cargaB = cargaMes[b] || 0;
                    if (cargaA !== cargaB) {
                        return cargaA - cargaB;
                    }
                    return a - b;
                });
                seleccionMes[modulo] = seleccionFinal;

                for (const operadorId of seleccionFinal) {
                    cargaMes[operadorId] = (cargaMes[operadorId] || 0) + 1;
                }
            }

            seleccionPorMes[mes] = seleccionMes;
        }

        const distribucion = modulosExtra.map((modulo) => {
            const cantidades = mesesObjetivo.map((mes) => (seleccionPorMes[mes]?.[modulo] || []).length);
            const total = cantidades.reduce((acc, value) => acc + value, 0);
            return {
                modulo,
                minimo: cantidades.length ? Math.min(...cantidades) : 0,
                maximo: cantidades.length ? Math.max(...cantidades) : 0,
                promedio: cantidades.length ? Number((total / cantidades.length).toFixed(2)) : 0,
            };
        });

        return {
            seleccionPorMes,
            ajustesAplicados,
            minimoObjetivo,
            distribucion,
            advertencias,
        };
    }

    generarVistaPreviaConstruccionWizard(): void {
        const operadoresIds = this.getOperadoresSeleccionadosCreacion();
        if (!operadoresIds.length) {
            alert('No hay operadores seleccionados para construir la vista previa.');
            return;
        }

        const mesesObjetivo = this.getMesesObjetivoWizard();
        if (!mesesObjetivo.length) {
            alert('Seleccione el mes objetivo antes de generar la vista previa.');
            return;
        }

        this.wizardPreviewGenerando = true;
        try {
            const planTurnos = this.construirPlanTurnosBaseConCoberturaWizard(operadoresIds, mesesObjetivo, this.selectedYear);
            const planModulos = this.construirPlanModulosExtraMinimoWizard(operadoresIds, mesesObjetivo);
            const advertencias = [
                ...planTurnos.advertencias,
                ...planModulos.advertencias,
            ];

            const nextTemporales: Record<string, number | null> = {};
            for (const row of planTurnos.payload) {
                const key = this.getTurnoTemporalKey(Number(row.agente_id), Number(row.mes), Number(row.dia));
                nextTemporales[key] = Number(row.turno_id);
            }
            this.turnosAsignadosTemporales = nextTemporales;

            if (planTurnos.diasConCoberturaInsuficiente > 0) {
                advertencias.push(
                    `Hay ${planTurnos.diasConCoberturaInsuficiente} día(s) que no alcanzan la cobertura objetivo por falta de operadores disponibles.`,
                );
            }
            if (planTurnos.diasConFranjasSinCobertura > 0) {
                advertencias.push(
                    `Hay ${planTurnos.diasConFranjasSinCobertura} día(s) con al menos una franja horaria por debajo del objetivo.`,
                );
            }

            this.wizardPreviewResumen = {
                alcance: this.getWizardScopeLabel(),
                operadores: operadoresIds.length,
                meses: mesesObjetivo.length,
                turnosBasePlanificados: planTurnos.payload.length,
                turnosAutocompletados: planTurnos.autocompletados,
                diasConCoberturaObjetivo: planTurnos.diasConObjetivoCumplido,
                totalDias: planTurnos.totalDias,
                diasConFranjasSinCobertura: planTurnos.diasConFranjasSinCobertura,
                diasConCoberturaInsuficiente: planTurnos.diasConCoberturaInsuficiente,
                ajustesModulosMinimos: planModulos.ajustesAplicados,
                minimoOperadoresPorModulo: planModulos.minimoObjetivo,
                distribucionModulos: planModulos.distribucion,
                advertencias,
            };
            this.wizardPreviewAprobada = false;
            this.wizardPreviewDesactualizada = false;
            this.wizardMesVista = this.getPrimerMesObjetivoWizard();
            this.pasoActualCreacion = 3;
        } finally {
            this.wizardPreviewGenerando = false;
        }
    }

    getTurnosWizardBase(): Turno[] {
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const listaModulo = this.turnosPorModulo[moduloObjetivo] || [];
        if (!listaModulo.length) {
            this.cargarTurnosModuloWizard(moduloObjetivo);
        }
        const lista = listaModulo.length ? listaModulo : this.turnos;
        const vistos = new Set<string>();
        return lista.filter((t) => {
            if (!t?.id) return false;
            const key = String(t.codigo || '').toUpperCase().trim() || `ID-${t.id}`;
            if (vistos.has(key)) return false;
            vistos.add(key);
            if (moduloObjetivo === 'supervisores') {
                return (t.modulo_calendario || '').toLowerCase() === 'supervisores';
            }
            if (moduloObjetivo === DEFAULT_CALENDAR_MODULE) {
                return String(t.codigo || '').toUpperCase() !== 'V';
            }
            return (t.modulo_calendario || DEFAULT_CALENDAR_MODULE) === moduloObjetivo;
        });
    }

    private cargarTurnosModuloWizard(modulo: CalendarModule): void {
        const listaExistente = this.turnosPorModulo[modulo];
        if (Array.isArray(listaExistente) && listaExistente.length > 0) {
            return;
        }
        if (this.turnosModuloCargando.has(modulo) || this.turnosModuloIntentado.has(modulo)) {
            return;
        }
        this.turnosModuloCargando.add(modulo);
        this.turnosModuloIntentado.add(modulo);
        this.turnosService.getAll(modulo).pipe(catchError(() => of([] as Turno[]))).subscribe((lista) => {
            const turnosModulo = (lista || []).map((turno) => ({
                ...turno,
                modulo_calendario: (turno.modulo_calendario || modulo) as CalendarModule,
            }));
            this.turnosPorModulo[modulo] = turnosModulo;
            for (const turno of turnosModulo) {
                this.turnosPorId[turno.id] = turno;
            }
            this.turnosModuloCargando.delete(modulo);
            this.invalidateViewMemoCaches();
        });
    }

    getTurnoHorarioLabelWizard(turno: Turno): string {
        const inicio = String(turno.hora_inicio || '').slice(0, 5);
        const fin = String(turno.hora_fin || '').slice(0, 5);
        if (inicio && fin) {
            return `${inicio} - ${fin}`;
        }
        const hora = String(turno.hora || '').trim();
        if (hora) {
            return hora;
        }
        return String(turno.nombre || '').trim() || 'Horario no definido';
    }

    getOperadoresPorClase(clase: ShiftClass): Agente[] {
        if (clase !== '4-2') {
            return [];
        }
        const seleccionados = new Set(this.getOperadoresSeleccionadosCreacion());
        return this.agentes.filter((a) => seleccionados.has(a.id));
    }


    getTurnosPorClase(_clase: ShiftClass): Turno[] {
        const vistos = new Set<number>();
        return this.turnos.filter((t) => {
            if (vistos.has(t.id)) return false;
            vistos.add(t.id);
            const modulo = t.modulo_calendario || this.activeModule;
            return t.codigo !== 'V' && modulo === DEFAULT_CALENDAR_MODULE;
        });
    }

    seleccionarTodosOperadoresCreacion(): void {
        for (const agente of this.agentes.filter((a) => a.activo)) {
            this.operadoresSeleccionadosCreacion[agente.id] = true;
        }
        this.invalidarVistaPreviaWizard();
    }

    limpiarSeleccionOperadoresCreacion(): void {
        this.operadoresSeleccionadosCreacion = {};
        this.invalidarVistaPreviaWizard();
    }

    asignarClaseATodos(clase: ShiftClass): void {
        for (const id of this.getOperadoresSeleccionadosCreacion()) {
            this.claseTurnoPorOperador[id] = clase;
        }
        this.invalidarVistaPreviaWizard();
    }

    getTurnoTemporalKey(agenteId: number, mes: number, dia: number): string {
        return `${agenteId}-${mes}-${dia}`;
    }

    getTurnoTemporal(agenteId: number, mes: number, dia: number): number | null {
        const key = this.getTurnoTemporalKey(agenteId, mes, dia);
        return this.turnosAsignadosTemporales[key] ?? null;
    }

    setTurnoTemporal(agenteId: number, mes: number, dia: number, turnoId: number | null): void {
        const key = this.getTurnoTemporalKey(agenteId, mes, dia);
        if (turnoId == null) {
            delete this.turnosAsignadosTemporales[key];
        } else {
            this.turnosAsignadosTemporales[key] = turnoId;
        }
        this.invalidarVistaPreviaWizard();
    }

    asignarTurnoAutomatico(clase: ShiftClass): void {
        const operadores = this.getOperadoresPorClase(clase);
        const turnosClase = this.getTurnosPorClase(clase);

        if (turnosClase.length === 0) {
            alert('No hay turnos disponibles. Verifique que existan turnos en la base de datos.');
            return;
        }

        const y = this.selectedYear;
        const meses = Array.from({ length: 12 }, (_, i) => i + 1);

        for (const agente of operadores) {
            let indiceTurno = 0;

            for (const mes of meses) {
                const diasEnMes = new Date(y, mes, 0).getDate();

                for (let dia = 1; dia <= diasEnMes; dia++) {
                    const fecha = new Date(y, mes - 1, dia);
                    const esLaboral = this.esDiaLaboralPorClase(fecha, clase, `${y}-01-01`);

                    if (esLaboral) {
                        const turno = turnosClase[indiceTurno % turnosClase.length];
                        this.setTurnoTemporal(agente.id, mes, dia, turno.id);
                        indiceTurno++;
                    }
                }
            }
        }
    }

    limpiarTurnosClase(clase: ShiftClass): void {
        const operadores = this.getOperadoresPorClase(clase);
        const meses = Array.from({ length: 12 }, (_, i) => i + 1);

        for (const agente of operadores) {
            for (const mes of meses) {
                const diasEnMes = new Date(this.selectedYear, mes, 0).getDate();
                for (let dia = 1; dia <= diasEnMes; dia++) {
                    this.setTurnoTemporal(agente.id, mes, dia, null);
                }
            }
        }
    }

    getWizardCalendarWeeks(mes: number): Array<Array<number | null>> {
        const y = this.selectedYear;
        const firstDow = new Date(y, mes - 1, 1).getDay();
        const daysInMonth = new Date(y, mes, 0).getDate();
        const offset = firstDow === 0 ? 6 : firstDow - 1;
        const cells: Array<number | null> = [];
        for (let i = 0; i < offset; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) cells.push(d);
        while (cells.length % 7 !== 0) cells.push(null);
        const rows: Array<Array<number | null>> = [];
        for (let i = 0; i < cells.length; i += 7) {
            rows.push(cells.slice(i, i + 7));
        }
        return rows;
    }

    private getWizardDiasSeleccionadosSet(clase: ShiftClass): Set<number> {
        return this.wizardDiasSeleccionados;
    }

    private setWizardDiasSeleccionadosSet(clase: ShiftClass, dias: Set<number>): void {
        this.wizardDiasSeleccionados = dias;
    }

    private resetWizardDiasSeleccionados(): void {
        this.wizardDiasSeleccionados = new Set();
    }

    toggleDiaWizard(dia: number, clase: ShiftClass): void {
        const next = new Set(this.getWizardDiasSeleccionadosSet(clase));
        if (next.has(dia)) {
            next.delete(dia);
        } else {
            next.add(dia);
        }
        this.setWizardDiasSeleccionadosSet(clase, next);
    }

    isDiaSeleccionadoWizard(dia: number | null, clase: ShiftClass): boolean {
        if (dia === null) return false;
        return this.getWizardDiasSeleccionadosSet(clase).has(dia);
    }

    isDiaSemanaWizardDay(dia: number | null, mes: number): boolean {
        if (dia === null) return false;
        const dow = new Date(this.selectedYear, mes - 1, dia).getDay();
        return dow === 0 || dow === 6;
    }

    onWizardMesVistaChange(value: number): void {
        const mes = Math.max(1, Math.min(12, Math.trunc(Number(value) || this.wizardMesVista)));
        if (mes === this.wizardMesVista) {
            return;
        }
        this.wizardMesVista = mes;
        this.resetWizardDiasSeleccionados();
        this.wizardCeldasSeleccionadasPaso3 = new Set();
    }

    getWizardDiasSeleccionadosOrdenados(clase: ShiftClass): number[] {
        return Array.from(this.getWizardDiasSeleccionadosSet(clase)).sort((a, b) => a - b);
    }

    getWizardDiasSeleccionadosCount(clase: ShiftClass): number {
        return this.getWizardDiasSeleccionadosSet(clase).size;
    }

    getWizardDiaEtiqueta(dia: number): string {
        return `${this.getWeekdayShortForMonth(this.wizardMesVista, dia)} ${dia}`;
    }

    getOperadoresPaso2Wizard(): Agente[] {
        const seleccionados = new Set(this.getOperadoresSeleccionadosCreacion());
        return this.agentes
            .filter((a) => seleccionados.has(a.id))
            .sort((a, b) => `${a.nombre} ${a.apellido || ''}`.localeCompare(`${b.nombre} ${b.apellido || ''}`));
    }

    getClaseTurnoOperadorWizard(agenteId: number): ShiftClass {
        return this.claseTurnoPorOperador[agenteId] || '4-2';
    }

    setClaseTurnoOperadorWizard(agenteId: number, clase: ShiftClass): void {
        this.claseTurnoPorOperador[agenteId] = clase;
        this.invalidarVistaPreviaWizard();
    }

    getCoberturaObjetivoDiaWizard(mes: number, dia: number): number {
        const dow = new Date(this.selectedYear, mes - 1, dia).getDay();
        return (dow === 0 || dow === 6) ? this.wizardCoberturaObjetivoFinSemana : this.wizardCoberturaObjetivoLaborables;
    }

    private esDisponibleSegunCicloWizard(agenteId: number, fecha: Date): boolean {
        const grupo = this.getOperadoresPaso2Wizard().map((a) => a.id);
        return this.esDisponibleSegunCicloConGrupoWizard(agenteId, fecha, grupo, DEFAULT_CALENDAR_MODULE);
    }

    generarTurnosAutomaticosAnualPorCobertura(): void {
        if (this.wizardScopeCreacion !== 'anual') {
            alert('Esta generación automática aplica solo en alcance anual.');
            return;
        }
        const operadores = this.getOperadoresPaso2Wizard();
        const operadoresIds = operadores.map((o) => o.id).sort((a, b) => a - b);
        const supervisoresIds = this.getSupervisoresActivosWizard();

        if (!operadoresIds.length && !supervisoresIds.length) {
            alert('No hay operadores ni supervisores activos para generar turnos.');
            return;
        }

        const turnosBase = this.getTurnosBasePlanificacionWizard();
        if (operadoresIds.length > 0 && !turnosBase.length) {
            alert('No hay turnos base disponibles para generar el calendario anual.');
            return;
        }

        this.turnosAsignadosTemporales = {};
        const plan = operadoresIds.length
            ? this.construirPlanTurnosBaseConCoberturaWizard(
                operadoresIds,
                this.months,
                this.selectedYear,
            )
            : {
                payload: [] as any[],
                autocompletados: 0,
                diasConObjetivoCumplido: 0,
                totalDias: 0,
                diasConFranjasSinCobertura: 0,
                diasConCoberturaInsuficiente: 0,
                advertencias: [] as string[],
            };
        const planSupervisores = this.construirPlanSupervisoresAutomaticoAnualWizard(
            supervisoresIds,
            this.months,
            this.selectedYear,
        );
        const payloadTotal = [...plan.payload, ...planSupervisores.payload];

        const nextTemporales: Record<string, number | null> = {};
        for (const row of payloadTotal) {
            const key = this.getTurnoTemporalKey(row.agente_id, row.mes, row.dia);
            nextTemporales[key] = row.turno_id;
        }
        this.turnosAsignadosTemporales = nextTemporales;
        this.invalidarVistaPreviaWizard();

        const advertencias = [
            ...plan.advertencias,
            ...planSupervisores.advertencias,
            plan.diasConCoberturaInsuficiente > 0
                ? `Cobertura diaria insuficiente en ${plan.diasConCoberturaInsuficiente} día(s).`
                : '',
            plan.diasConFranjasSinCobertura > 0
                ? `Franjas sin cobertura en ${plan.diasConFranjasSinCobertura} día(s).`
                : '',
        ].filter((msg) => !!msg);

        alert(
            `Generación automática anual completada.\n\n`
            + `• Turnos base planificados: ${plan.payload.length}\n`
            + `• Turnos supervisores (O/V): ${planSupervisores.asignaciones}\n`
            + `• Turnos autocompletados para cubrir huecos: ${plan.autocompletados}\n`
            + (plan.totalDias > 0
                ? `• Días con cobertura objetivo cumplida: ${plan.diasConObjetivoCumplido}/${plan.totalDias}`
                : '• Cobertura base: no aplica (sin operadores base activos)')
            + `${advertencias.length ? `\n\nAdvertencias:\n- ${advertencias.join('\n- ')}` : ''}`,
        );
    }

    getWizardPaso2TurnoCodigo(agenteId: number, dia: number): string {
        const mes = this.wizardMesObjetivo || this.selectedMonth;
        const turnoId = this.getTurnoTemporal(agenteId, mes, dia);
        if (!turnoId) return '';
        return this.deduplicarIniciales(this.getTurnoCodigo(turnoId) || '');
    }

    getWizardPaso2TurnoColor(agenteId: number, dia: number): string {
        const mes = this.wizardMesObjetivo || this.selectedMonth;
        const turnoId = this.getTurnoTemporal(agenteId, mes, dia);
        if (!turnoId) return '#cbd5e1';
        return this.getTurnoColor(turnoId);
    }

    getWizardDiaCodigo(dia: number | null, clase: ShiftClass): string {
        if (!dia) return '';
        const operadores = this.getOperadoresSeleccionadosCreacion();
        for (const agenteId of operadores) {
            const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
            if (turnoId) {
                return this.deduplicarIniciales(this.getTurnoCodigo(turnoId));
            }
        }
        return '';
    }

    getWizardDiaFranja(dia: number | null, clase: ShiftClass): string {
        if (!dia) return '';
        const operadores = this.getOperadoresSeleccionadosCreacion();
        for (const agenteId of operadores) {
            const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
            if (!turnoId) continue;
            const turno = this.turnosPorId[turnoId] || null;
            if (!turno) continue;
            const inicio = String(turno.hora_inicio || '').slice(0, 5);
            const fin = String(turno.hora_fin || '').slice(0, 5);
            if (inicio && fin) return `${inicio} - ${fin}`;
            const hora = String(turno.hora || '').trim();
            if (hora) return hora;
        }
        return '';
    }

    getWizardDiaCodigoOperador(dia: number | null): string {
        if (!dia || !this.wizardOperadorTurnosId) return '';
        const turnoId = this.getTurnoTemporal(this.wizardOperadorTurnosId, this.wizardMesVista, dia);
        if (!turnoId) return '';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const codigo = this.getTurnoCodigo(turnoId, moduloObjetivo) || this.getTurnoCodigo(turnoId);
        return this.deduplicarIniciales(codigo);
    }

    getWizardDiaColorOperador(dia: number | null): string {
        if (!dia || !this.wizardOperadorTurnosId) return 'transparent';
        const turnoId = this.getTurnoTemporal(this.wizardOperadorTurnosId, this.wizardMesVista, dia);
        if (!turnoId) return 'transparent';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const colorModulo = this.getTurnoColor(turnoId, moduloObjetivo);
        if (colorModulo && colorModulo !== '#ffffff') {
            return colorModulo;
        }
        return this.getTurnoColor(turnoId);
    }

    getWizardDiaFranjaOperador(dia: number | null): string {
        if (!dia || !this.wizardOperadorTurnosId) return '';
        const turnoId = this.getTurnoTemporal(this.wizardOperadorTurnosId, this.wizardMesVista, dia);
        if (!turnoId) return '';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const turno = this.getTurnoPorModuloId(turnoId, moduloObjetivo) || this.turnosPorId[turnoId] || null;
        if (!turno) return '';
        const inicio = String(turno.hora_inicio || '').slice(0, 5);
        const fin = String(turno.hora_fin || '').slice(0, 5);
        if (inicio && fin) return `${inicio} - ${fin}`;
        const hora = String(turno.hora || '').trim();
        if (hora) return hora;
        return this.getTurnoHorarioLabelWizard(turno);
    }

    getWizardDiaCodigoOperadorFila(agenteId: number, dia: number): string {
        const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
        if (!turnoId) return '';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const codigo = this.getTurnoCodigo(turnoId, moduloObjetivo) || this.getTurnoCodigo(turnoId);
        return this.deduplicarIniciales(codigo);
    }

    getWizardDiaColorOperadorFila(agenteId: number, dia: number): string {
        const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
        if (!turnoId) return 'transparent';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const colorModulo = this.getTurnoColor(turnoId, moduloObjetivo);
        if (colorModulo && colorModulo !== '#ffffff') {
            return colorModulo;
        }
        return this.getTurnoColor(turnoId);
    }

    getWizardDiaFranjaOperadorFila(agenteId: number, dia: number): string {
        const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
        if (!turnoId) return '';
        const moduloObjetivo = this.getWizardModuloObjetivo();
        const turno = this.getTurnoPorModuloId(turnoId, moduloObjetivo) || this.turnosPorId[turnoId] || null;
        if (!turno) return '';
        const inicio = String(turno.hora_inicio || '').slice(0, 5);
        const fin = String(turno.hora_fin || '').slice(0, 5);
        if (inicio && fin) return `${inicio} - ${fin}`;
        const hora = String(turno.hora || '').trim();
        if (hora) return hora;
        return this.getTurnoHorarioLabelWizard(turno);
    }

    private getWizardPaso3Turno(agenteId: number, dia: number): Turno | null {
        const turnoId = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
        if (!turnoId) return null;
        const moduloObjetivo = this.getWizardModuloObjetivo();
        return this.getTurnoPorModuloId(turnoId, moduloObjetivo) || this.turnosPorId[turnoId] || null;
    }

    getWizardPaso3OperadoresPorDia(day: number): number {
        const operadores = this.getOperadoresTurnosWizard();
        return operadores.filter((agente) => !!this.getWizardPaso3Turno(agente.id, day)).length;
    }

    getWizardPaso3CoberturaFranjas(): Array<{ franja: FranjaHoraria; counts: number[] }> {
        const dias = this.getDaysInMonth(this.wizardMesVista);
        const operadores = this.getOperadoresTurnosWizard();
        return (this.franjas || []).map((franja) => ({
            franja,
            counts: dias.map((day) => {
                return operadores.filter((agente) => {
                    const turno = this.getWizardPaso3Turno(agente.id, day);
                    if (!turno?.hora_inicio || !turno?.hora_fin) return false;
                    return this.turnoSolapaFranja(
                        turno.hora_inicio,
                        turno.hora_fin,
                        franja.hora_inicio,
                        franja.hora_fin,
                    );
                }).length;
            }),
        }));
    }

    getTotalTurnosTemporalesAsignados(): number {
        return Object.values(this.turnosAsignadosTemporales).filter((turnoId) => turnoId != null).length;
    }

    prevMesWizard(): void {
        if (this.wizardMesVista > 1) {
            this.wizardMesVista--;
            this.resetWizardDiasSeleccionados();
        }
    }

    nextMesWizard(): void {
        if (this.wizardMesVista < 12) {
            this.wizardMesVista++;
            this.resetWizardDiasSeleccionados();
        }
    }

    limpiarSeleccionDiasWizard(clase: ShiftClass): void {
        this.setWizardDiasSeleccionadosSet(clase, new Set());
    }

    seleccionarLaborablesWizard(clase: ShiftClass): void {
        const daysInMonth = new Date(this.selectedYear, this.wizardMesVista, 0).getDate();
        const nueva = new Set<number>();
        for (let dia = 1; dia <= daysInMonth; dia++) nueva.add(dia);
        this.setWizardDiasSeleccionadosSet(clase, nueva);
    }

    asignarTurnoADiasSeleccionados(clase: ShiftClass): void {
        const turnoId = this.wizardTurnoAsignar;
        if (!turnoId) {
            alert('Seleccione un turno primero.');
            return;
        }
        const diasSeleccionados = this.getWizardDiasSeleccionadosSet(clase);
        if (diasSeleccionados.size === 0) {
            alert('Seleccione al menos un día en el calendario.');
            return;
        }
        const operadores = this.getOperadoresSeleccionadosCreacion();
        for (const agenteId of operadores) {
            for (const dia of diasSeleccionados) {
                this.setTurnoTemporal(agenteId, this.wizardMesVista, dia, turnoId);
            }
        }
        this.setWizardDiasSeleccionadosSet(clase, new Set());
    }

    asignarTurnoADiasSeleccionadosOperador(): void {
        const turnoId = this.wizardTurnoAsignar;
        if (!turnoId) {
            alert('Seleccione un turno primero.');
            return;
        }
        if (!this.wizardCeldasSeleccionadasPaso3.size) {
            alert('Seleccione al menos una celda en el calendario.');
            return;
        }
        for (const key of this.wizardCeldasSeleccionadasPaso3) {
            const [agenteStr, diaStr] = key.split('-');
            const agenteId = Number(agenteStr);
            const dia = Number(diaStr);
            if (!Number.isFinite(agenteId) || !Number.isFinite(dia)) continue;
            this.setTurnoTemporal(agenteId, this.wizardMesVista, dia, turnoId);
        }
        this.wizardCeldasSeleccionadasPaso3 = new Set();
    }

    private getWizardPaso3CeldaKey(agenteId: number, dia: number): string {
        return `${agenteId}-${dia}`;
    }

    private getWizardPaso3TemporalKey(agenteId: number, dia: number): string {
        return this.getTurnoTemporalKey(agenteId, this.wizardMesVista, dia);
    }

    private registrarOriginalPaso3SiNoExiste(agenteId: number, dia: number): void {
        const key = this.getWizardPaso3TemporalKey(agenteId, dia);
        if (Object.prototype.hasOwnProperty.call(this.wizardPaso3CambiosOriginales, key)) return;
        this.wizardPaso3CambiosOriginales[key] = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
    }

    onCeldaWizardPaso3Click(agenteId: number, dia: number): void {
        this.toggleCeldaWizardPaso3(agenteId, dia);
        const turnoId = this.wizardTurnoAsignar;
        if (!turnoId) return;
        this.registrarOriginalPaso3SiNoExiste(agenteId, dia);
        this.setTurnoTemporal(agenteId, this.wizardMesVista, dia, turnoId);
    }

    toggleCeldaWizardPaso3(agenteId: number, dia: number): void {
        const key = this.getWizardPaso3CeldaKey(agenteId, dia);
        const next = new Set(this.wizardCeldasSeleccionadasPaso3);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        this.wizardCeldasSeleccionadasPaso3 = next;
    }

    isCeldaSeleccionadaWizardPaso3(agenteId: number, dia: number): boolean {
        return this.wizardCeldasSeleccionadasPaso3.has(this.getWizardPaso3CeldaKey(agenteId, dia));
    }

    getCeldasSeleccionadasCountPaso3(): number {
        return this.wizardCeldasSeleccionadasPaso3.size;
    }

    seleccionarTodasCeldasPaso3(): void {
        const next = new Set<string>();
        const dias = this.getDaysInMonth(this.wizardMesVista);
        for (const agente of this.getOperadoresTurnosWizard()) {
            for (const dia of dias) {
                next.add(this.getWizardPaso3CeldaKey(agente.id, dia));
            }
        }
        this.wizardCeldasSeleccionadasPaso3 = next;
    }

    limpiarSeleccionCeldasPaso3(): void {
        for (const [key, original] of Object.entries(this.wizardPaso3CambiosOriginales)) {
            const [agenteStr, mesStr, diaStr] = key.split('-');
            const agenteId = Number(agenteStr);
            const mes = Number(mesStr);
            const dia = Number(diaStr);
            if (!Number.isFinite(agenteId) || !Number.isFinite(mes) || !Number.isFinite(dia)) continue;
            const temporalKey = this.getTurnoTemporalKey(agenteId, mes, dia);
            if (original == null) {
                delete this.turnosAsignadosTemporales[temporalKey];
            } else {
                this.turnosAsignadosTemporales[temporalKey] = original;
            }
        }
        this.wizardPaso3CambiosOriginales = {};
        this.wizardCeldasSeleccionadasPaso3 = new Set();
    }

    getTotalTurnosTemporalesOperadorWizard(): number {
        const operadores = this.getOperadoresTurnosWizard();
        if (!operadores.length) return 0;
        const meses = this.getMesesObjetivoWizard();
        let total = 0;
        for (const mes of meses) {
            const diasMes = new Date(this.selectedYear, mes, 0).getDate();
            for (const operador of operadores) {
                for (let dia = 1; dia <= diasMes; dia++) {
                    if (this.getTurnoTemporal(operador.id, mes, dia)) {
                        total++;
                    }
                }
            }
        }
        return total;
    }

    async guardarTurnosOperadorWizard(): Promise<void> {
        const operadores = this.getOperadoresTurnosWizard();
        if (!operadores.length) {
            alert('No hay operadores para guardar.');
            return;
        }
        const meses = this.getMesesObjetivoWizard();
        if (!meses.length) {
            alert('Seleccione un mes objetivo.');
            return;
        }
        const payload: any[] = [];
        const guardadoPorOperador: Record<number, number> = {};
        const moduloObjetivo = this.getWizardModuloObjetivo();
        for (const operador of operadores) {
            guardadoPorOperador[operador.id] = 0;
            for (const mes of meses) {
                const diasMes = new Date(this.selectedYear, mes, 0).getDate();
                for (let dia = 1; dia <= diasMes; dia++) {
                    const turnoId = this.getTurnoTemporal(operador.id, mes, dia);
                    if (!turnoId) continue;
                    payload.push({
                        agente_id: operador.id,
                        anio: this.selectedYear,
                        mes,
                        dia,
                        turno_id: turnoId,
                        modulo_calendario: moduloObjetivo,
                    });
                    guardadoPorOperador[operador.id]++;
                }
            }
        }
        if (!payload.length) {
            alert('No hay turnos asignados para guardar.');
            return;
        }

        this.wizardGuardandoTurnosOperador = true;
        try {
            for (const operador of operadores) {
                const clase = this.claseTurnoPorOperador[operador.id] || '4-2';
                for (const mes of meses) {
                    const mesStr = String(mes).padStart(2, '0');
                    const diasMes = new Date(this.selectedYear, mes, 0).getDate();
                    try {
                        await firstValueFrom(this.asignacionesCalendarioService.create({
                            agente_id: operador.id,
                            modulo_calendario: moduloObjetivo,
                            clase_turno: clase,
                            fecha_inicio: `${this.selectedYear}-${mesStr}-01`,
                            fecha_fin: `${this.selectedYear}-${mesStr}-${String(diasMes).padStart(2, '0')}`,
                        }));
                    } catch {
                    }
                }
            }

            await this.bulkAsignarSinLimite(payload);
            for (const operador of operadores) {
                this.wizardTurnosGuardadosPorOperador[operador.id] = guardadoPorOperador[operador.id] || 0;
            }
            this.wizardPaso3CambiosOriginales = {};
            this.wizardCeldasSeleccionadasPaso3 = new Set();
            this.cargarReglasCalendario();
            this.cargarAsignaciones();
            alert('Turnos guardados correctamente para los operadores visibles.');
        } catch (err) {
            console.error('Error al guardar turnos de operadores en wizard:', err);
            alert('No fue posible guardar los turnos.');
        } finally {
            this.wizardGuardandoTurnosOperador = false;
        }
    }
    getWizardDiaColor(dia: number | null, clase: ShiftClass): string {
        if (!dia) return 'transparent';
        const operadores = this.getOperadoresSeleccionadosCreacion();
        for (const agenteId of operadores) {
            const tid = this.getTurnoTemporal(agenteId, this.wizardMesVista, dia);
            if (tid) return this.getTurnoColor(tid);
        }
        return 'transparent';
    }
    getWizardDiaAsignados(dia: number | null, clase: ShiftClass): number {
        if (!dia) return 0;
        return this.getOperadoresSeleccionadosCreacion().filter(
            (id) => this.getTurnoTemporal(id, this.wizardMesVista, dia) !== null,
        ).length;
    }

    getMesesIncompletosWizard(): number[] {
        const operadores = this.getOperadoresSeleccionadosCreacion();
        if (!operadores.length) return [];
        const meses = this.getMesesObjetivoWizard();
        const incompletos: number[] = [];
        for (const mes of meses) {
            const dias = new Date(this.selectedYear, mes, 0).getDate();
            let completo = true;
            for (const agenteId of operadores) {
                for (let dia = 1; dia <= dias; dia++) {
                    if (!this.getTurnoTemporal(agenteId, mes, dia)) {
                        completo = false;
                        break;
                    }
                }
                if (!completo) break;
            }
            if (!completo) incompletos.push(mes);
        }
        return incompletos;
    }

    getModulosExtraWizard(): CalendarModule[] {
        return ['bitacora', 'reclamos_en_linea', 'servicios_en_linea'];
    }

    getWizardScopeLabel(): string {
        if (this.wizardScopeCreacion === 'anual') {
            return 'Anual';
        }
        return `Mensual (${this.getMonthName(this.wizardMesObjetivo || this.selectedMonth)})`;
    }

    toggleOperadorModuloWizard(modulo: CalendarModule, agenteId: number): void {
        const map = this.wizardOperadoresModulo[modulo] || {};
        map[agenteId] = !map[agenteId];
        this.wizardOperadoresModulo[modulo] = map;
        this.invalidarVistaPreviaWizard();
    }

    isOperadorModuloWizard(modulo: CalendarModule, agenteId: number): boolean {
        return !!this.wizardOperadoresModulo[modulo]?.[agenteId];
    }

    seleccionarTodosOperadoresModuloWizard(modulo: CalendarModule): void {
        const map: Record<number, boolean> = {};
        for (const id of this.getOperadoresSeleccionadosCreacion()) {
            map[id] = true;
        }
        this.wizardOperadoresModulo[modulo] = map;
        this.invalidarVistaPreviaWizard();
    }

    limpiarOperadoresModuloWizard(modulo: CalendarModule): void {
        this.wizardOperadoresModulo[modulo] = {};
        this.invalidarVistaPreviaWizard();
    }

    private normalizarCodigoTurnoWizard(value: string): string {
        return String(value || '')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
    }

    getTurnosBaseParaReglaWizard(): Turno[] {
        const base = this.getTurnosFuenteReglaWizard();
        const vistos = new Set<string>();
        const resultado: Turno[] = [];
        for (const turno of base) {
            const norm = this.normalizarCodigoTurnoWizard(turno.codigo || '');
            if (!norm || vistos.has(norm)) continue;
            vistos.add(norm);
            resultado.push(turno);
        }
        return resultado.sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
    }

    private getTurnosFuenteReglaWizard(): Turno[] {
        const listaBase = this.getTurnosPorModulo(DEFAULT_CALENDAR_MODULE);
        return listaBase.filter((turno) => String(turno.codigo || '').toUpperCase() !== 'V');
    }

    getColorTurnoReglaWizard(turno: Turno): string {
        return this.getTurnoColor(turno.id);
    }

    isTurnoReglaSeleccionado(turno: Turno): boolean {
        return this.normalizarCodigoTurnoWizard(this.wizardReglaTurnoCodigo || '')
            === this.normalizarCodigoTurnoWizard(turno.codigo || '');
    }

    seleccionarTurnoReglaWizard(turno: Turno): void {
        this.wizardReglaTurnoCodigo = this.getCodigoTurnoVisual(turno.codigo);
    }

    getOperadoresConAsignacionEnModulosWizard(): Agente[] {
        const seleccionados = new Set(this.getOperadoresSeleccionadosCreacion());
        return this.agentes
            .filter((agente) => {
                if (!agente?.activo) return false;
                if (this.esSupervisorAgente(agente.id)) return false;
                return seleccionados.has(agente.id);
            })
            .sort((a, b) => `${a.nombre} ${a.apellido || ''}`.localeCompare(`${b.nombre} ${b.apellido || ''}`));
    }

    getModulosDestinoReglaWizard(): Array<'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea'> {
        return (['bitacora', 'reclamos_en_linea', 'servicios_en_linea'] as const)
            .filter((modulo) => !!this.wizardReglaModulosDestino[modulo]);
    }

    toggleModuloDestinoReglaWizard(modulo: 'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea'): void {
        this.wizardReglaModulosDestino = {
            ...this.wizardReglaModulosDestino,
            [modulo]: !this.wizardReglaModulosDestino[modulo],
        };
        this.wizardReglaTurnoCodigo = '';
        this.wizardReglaOperadores = {};
        this.invalidarVistaPreviaWizard();
    }

    isOperadorReglaWizard(agenteId: number): boolean {
        return !!this.wizardReglaOperadores[agenteId];
    }

    toggleOperadorReglaWizard(agenteId: number): void {
        const map = { ...this.wizardReglaOperadores };
        map[agenteId] = !map[agenteId];
        this.wizardReglaOperadores = map;
        this.invalidarVistaPreviaWizard();
    }

    seleccionarTodosOperadoresReglaWizard(): void {
        const map: Record<number, boolean> = {};
        for (const agente of this.getOperadoresConAsignacionEnModulosWizard()) {
            map[agente.id] = true;
        }
        this.wizardReglaOperadores = map;
        this.invalidarVistaPreviaWizard();
    }

    limpiarOperadoresReglaWizard(): void {
        this.wizardReglaOperadores = {};
        this.invalidarVistaPreviaWizard();
    }

    agregarReglaTurnoModuloWizard(): void {
        const codigoOriginal = String(this.wizardReglaTurnoCodigo || '').trim();
        const codigoNorm = this.normalizarCodigoTurnoWizard(codigoOriginal);
        if (!codigoNorm) {
            alert('Seleccione un turno para la regla.');
            return;
        }
        const existeTurnoBase = this.getTurnosBaseParaReglaWizard()
            .some((t) => this.normalizarCodigoTurnoWizard(t.codigo || '') === codigoNorm);
        if (!existeTurnoBase) {
            alert('El turno seleccionado no existe en catálogo base.');
            return;
        }
        const elegibles = this.getOperadoresConAsignacionEnModulosWizard().map((a) => a.id);
        const elegiblesSet = new Set(elegibles);
        const operadoresIds = Object.entries(this.wizardReglaOperadores)
            .filter(([, ok]) => !!ok)
            .map(([id]) => Number(id))
            .filter((id) => elegiblesSet.has(id))
            .sort((a, b) => a - b);
        if (!operadoresIds.length) {
            alert('Seleccione al menos un operador con asignación en módulos.');
            return;
        }
        const modulosDestino = this.getModulosDestinoReglaWizard();
        if (!modulosDestino.length) {
            alert('Seleccione al menos un módulo destino.');
            return;
        }
        this.wizardReglasTurnoModulo.push({
            turnoCodigo: this.getCodigoTurnoVisual(codigoOriginal),
            turnoCodigoNorm: codigoNorm,
            modulosDestino: modulosDestino as Array<'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea'>,
            operadoresIds,
        });
        this.invalidarVistaPreviaWizard();
    }

    eliminarReglaTurnoModuloWizard(index: number): void {
        if (index < 0 || index >= this.wizardReglasTurnoModulo.length) return;
        this.wizardReglasTurnoModulo.splice(index, 1);
        this.invalidarVistaPreviaWizard();
    }

    getDestinoReglaWizardLabel(modulosDestino: CalendarModule[] | Array<'bitacora' | 'reclamos_en_linea' | 'servicios_en_linea'>): string {
        const destinos = Array.isArray(modulosDestino) ? modulosDestino : [];
        const labels: string[] = [];
        for (const moduloDestino of destinos) {
            if (moduloDestino === 'bitacora') labels.push('Bitácora');
            if (moduloDestino === 'reclamos_en_linea') labels.push('Reclamos en Línea');
            if (moduloDestino === 'servicios_en_linea') labels.push('Servicios en Línea');
        }
        return labels.join(' + ');
    }

    getOperadorReglaWizardLabel(operadorId: number | null): string {
        if (!operadorId) return '';
        const agente = this.agentes.find((a) => a.id === operadorId);
        return agente ? `${agente.nombre} ${agente.apellido || ''}`.trim() : `Operador #${operadorId}`;
    }

    getOperadoresReglaWizardLabel(operadoresIds: number[]): string {
        const nombres = (operadoresIds || [])
            .map((id) => this.getOperadorReglaWizardLabel(id))
            .filter((n) => !!n);
        return nombres.join(', ');
    }

    private getTurnoIdPorCodigoNormEnModulo(modulo: CalendarModule, codigoNorm: string): number | null {
        const lista = this.getTurnosPorModulo(modulo);
        const found = lista.find((t) => this.normalizarCodigoTurnoWizard(t.codigo || '') === codigoNorm);
        return found?.id ?? null;
    }

    private obtenerTurnoDestinoPorInicialModulo(modulo: CalendarModule, codigoBase: string): number | null {
        const codigoNorm = this.normalizarCodigoTurnoWizard(codigoBase);
        const inicial = codigoNorm.charAt(0);
        if (!inicial) return null;
        const lista = this.getTurnosPorModulo(modulo);
        const exactoCodigo = lista.find((t) => this.normalizarCodigoTurnoWizard(t.codigo || '') === codigoNorm);
        if (exactoCodigo?.id) return exactoCodigo.id;
        const similaresCodigo = lista.find((t) => {
            const norm = this.normalizarCodigoTurnoWizard(t.codigo || '');
            return norm.startsWith(codigoNorm) || codigoNorm.startsWith(norm);
        });
        if (similaresCodigo?.id) return similaresCodigo.id;
        const contieneInicial = lista.find((t) => this.normalizarCodigoTurnoWizard(t.codigo || '').includes(inicial));
        if (contieneInicial?.id) return contieneInicial.id;
        const porInicial = lista.find((t) => this.normalizarCodigoTurnoWizard(t.codigo || '').charAt(0) === inicial);
        if (porInicial?.id) return porInicial.id;
        return null;
    }

    private coincideTurnoBaseConRegla(codigoTurnoBase: string, codigoRegla: string): boolean {
        const baseNorm = this.normalizarCodigoTurnoWizard(codigoTurnoBase);
        const reglaNorm = this.normalizarCodigoTurnoWizard(codigoRegla);
        if (!baseNorm || !reglaNorm) return false;
        if (baseNorm === reglaNorm) return true;
        return baseNorm.charAt(0) === reglaNorm.charAt(0);
    }

    private construirPayloadReglasPorCupo(
        operadoresIds: number[],
        mesesObjetivo: number[],
        anio: number,
    ): Promise<{ payload: any[]; aplicadas: number; omitidas: number }> {
        return (async () => {
            const payload: any[] = [];
            let aplicadas = 0;
            let omitidas = 0;
            if (!mesesObjetivo.length) {
                return { payload, aplicadas, omitidas };
            }
            for (const regla of this.wizardReglasTurnoModulo) {
                const permitidos = new Set((regla.operadoresIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id)));
                const seleccionados = operadoresIds.filter((id) => permitidos.has(id));
                for (const moduloDestino of (regla.modulosDestino || [])) {
                    const turnoDestinoId = this.obtenerTurnoDestinoPorInicialModulo(moduloDestino, regla.turnoCodigoNorm);
                    if (!turnoDestinoId) {
                        omitidas += (regla.operadoresIds || []).length;
                        continue;
                    }
                    for (const mes of mesesObjetivo) {
                        const diasMes = this.getDaysInMonth(mes);
                        for (const dia of diasMes) {
                            for (const agenteId of seleccionados) {
                                const turnoBaseId = this.getTurnoTemporal(agenteId, mes, dia);
                                if (!turnoBaseId) continue;
                                const codigoBase = this.getTurnoCodigo(turnoBaseId, DEFAULT_CALENDAR_MODULE) || '';
                                if (!this.coincideTurnoBaseConRegla(codigoBase, regla.turnoCodigoNorm)) {
                                    continue;
                                }
                                payload.push({
                                    agente_id: agenteId,
                                    anio,
                                    mes,
                                    dia,
                                    turno_id: turnoDestinoId,
                                    modulo_calendario: moduloDestino,
                                });
                                aplicadas++;
                            }
                        }
                    }
                }
            }
            return { payload, aplicadas, omitidas };
        })();
    }

    async confirmarCrearCalendario(): Promise<void> {
        if (!this.wizardPreviewResumen || this.wizardPreviewDesactualizada || !this.wizardPreviewAprobada) {
            alert('Debe generar y aprobar la vista previa antes de aplicar la construcción del calendario.');
            return;
        }

        const scopeLabel = this.wizardScopeCreacion === 'anual'
            ? `el año ${this.selectedYear} completo`
            : `${this.getMonthName(this.wizardMesObjetivo || this.selectedMonth)} ${this.selectedYear}`;
        if (!confirm(`¿Crear calendario de turnos para ${scopeLabel}?`)) {
            return;
        }
        this.mostrandoModalCrearCalendario = false;
        this.creandoCalendario = true;
        this.mostrandoProgresoBulk = true;

        try {
            const operadoresIds = this.getOperadoresSeleccionadosCreacion();
            const incluirSupervisoresAutomatico = this.wizardScopeCreacion === 'anual' && this.wizardModoCreacionAnual === 'automatica';
            const supervisoresIds = incluirSupervisoresAutomatico ? this.getSupervisoresActivosWizard() : [];

            if (operadoresIds.length === 0 && supervisoresIds.length === 0) {
                alert('No hay operadores ni supervisores seleccionados.');
                return;
            }

            const y = this.selectedYear;
            const mesesObjetivo = this.getMesesObjetivoWizard();
            const mesesReglasObjetivo = this.getMesesAplicacionReglasWizard();
            if (!mesesObjetivo.length) {
                alert('Seleccione un mes para crear calendario mensual.');
                return;
            }
            if (this.wizardReglasTurnoModulo.length > 0 && !mesesReglasObjetivo.length) {
                alert('Seleccione al menos un mes para aplicar las reglas automáticas.');
                return;
            }

            const planTurnos = this.construirPlanTurnosBaseConCoberturaWizard(operadoresIds, mesesObjetivo, y);
            const planSupervisores = incluirSupervisoresAutomatico
                ? this.construirPlanSupervisoresAutomaticoAnualWizard(supervisoresIds, mesesObjetivo, y)
                : {
                    payload: [] as any[],
                    asignaciones: 0,
                    advertencias: [] as string[],
                };
            const planModulos = this.construirPlanModulosExtraMinimoWizard(operadoresIds, mesesObjetivo);
            const payloadTurnosBase = [...planTurnos.payload, ...planSupervisores.payload];
            const nextTemporales: Record<string, number | null> = {};
            for (const row of payloadTurnosBase) {
                const key = this.getTurnoTemporalKey(Number(row.agente_id), Number(row.mes), Number(row.dia));
                nextTemporales[key] = Number(row.turno_id);
            }
            this.turnosAsignadosTemporales = nextTemporales;

            this.progresoBulkTexto = 'Paso 1/5: Creando reglas de calendario...';
            this.progresoBulkPct = 20;

            for (const agenteId of operadoresIds) {
                for (const mes of mesesObjetivo) {
                    try {
                        await firstValueFrom(
                            this.asignacionesCalendarioService.desasignarPorMes(agenteId, 'turnos', y, mes, {
                                eliminarBase: false,
                                resetHistorico: false,
                            }),
                        );
                    } catch {
                    }
                }
            }

            for (const agenteId of operadoresIds) {
                try {
                    const clase = this.claseTurnoPorOperador[agenteId] || '4-2';
                    for (const mes of mesesObjetivo) {
                        const mesStr = String(mes).padStart(2, '0');
                        const diasMes = new Date(y, mes, 0).getDate();
                        const payload = {
                            agente_id: agenteId,
                            modulo_calendario: 'turnos' as CalendarModule,
                            clase_turno: clase,
                            fecha_inicio: `${y}-${mesStr}-01`,
                            fecha_fin: `${y}-${mesStr}-${String(diasMes).padStart(2, '0')}`,
                        };
                        await firstValueFrom(this.asignacionesCalendarioService.create(payload));
                    }
                } catch (err) {
                    console.error(`Error al crear regla para operador ${agenteId}:`, err);
                }
            }

            if (incluirSupervisoresAutomatico) {
                for (const supervisorId of supervisoresIds) {
                    for (const mes of mesesObjetivo) {
                        try {
                            await firstValueFrom(
                                this.asignacionesCalendarioService.desasignarPorMes(supervisorId, 'supervisores', y, mes, {
                                    eliminarBase: false,
                                    resetHistorico: false,
                                }),
                            );
                        } catch {
                        }
                    }
                }

                for (const supervisorId of supervisoresIds) {
                    try {
                        const clase = this.getClaseTurnoSupervisorWizard(supervisorId);
                        for (const mes of mesesObjetivo) {
                            const mesStr = String(mes).padStart(2, '0');
                            const diasMes = new Date(y, mes, 0).getDate();
                            const payload = {
                                agente_id: supervisorId,
                                modulo_calendario: 'supervisores' as CalendarModule,
                                clase_turno: clase,
                                fecha_inicio: `${y}-${mesStr}-01`,
                                fecha_fin: `${y}-${mesStr}-${String(diasMes).padStart(2, '0')}`,
                            };
                            await firstValueFrom(this.asignacionesCalendarioService.create(payload));
                        }
                    } catch (err) {
                        console.error(`Error al crear regla de supervisores para operador ${supervisorId}:`, err);
                    }
                }
            }

            this.progresoBulkPct = 45;
            this.progresoBulkTexto = 'Paso 2/5: Guardando turnos base...';
            await this.recargarReglasCalendarioAsync();
            if (payloadTurnosBase.length) {
                await this.bulkAsignarSinLimite(payloadTurnosBase);
            }
            this.progresoBulkTexto = 'Paso 3/5: Aplicando módulos extra...';
            this.progresoBulkPct = 65;
            const fallosModulosExtra: Array<{ agenteId: number; modulo: CalendarModule; mes: number }> = [];
            const modulosExtra = this.getModulosExtraWizard();

            for (const modulo of modulosExtra) {
                for (const agenteId of operadoresIds) {
                    for (const mes of mesesObjetivo) {
                        try {
                            await firstValueFrom(
                                this.asignacionesCalendarioService.desasignarPorMes(agenteId, modulo, y, mes, {
                                    eliminarBase: false,
                                    resetHistorico: false,
                                }),
                            );
                        } catch {
                        }
                    }
                }
            }

            for (const modulo of this.getModulosExtraWizard()) {
                for (const mes of mesesObjetivo) {
                    const mesStr = String(mes).padStart(2, '0');
                    const diasMes = new Date(y, mes, 0).getDate();
                    const agentesModuloMes = Array.from(new Set(planModulos.seleccionPorMes[mes]?.[modulo] || []));
                    for (const agenteId of agentesModuloMes) {
                        try {
                            await firstValueFrom(this.asignacionesCalendarioService.create({
                                agente_id: agenteId,
                                modulo_calendario: modulo,
                                clase_turno: '4-2' as ShiftClass,
                                fecha_inicio: `${y}-${mesStr}-01`,
                                fecha_fin: `${y}-${mesStr}-${String(diasMes).padStart(2, '0')}`,
                            }));
                        } catch (err) {
                            console.error(`Error aplicando módulo extra ${modulo} para operador ${agenteId} en mes ${mes}:`, err);
                            fallosModulosExtra.push({ agenteId, modulo, mes });
                        }
                    }
                }
            }
            this.progresoBulkTexto = 'Paso 4/5: Aplicando reglas automáticas...';
            this.progresoBulkPct = 82;
            const { payload: payloadReglasDinamicas, aplicadas: reglasAplicadas, omitidas: reglasOmitidasSinTurnoDestino } =
                await this.construirPayloadReglasPorCupo(operadoresIds, mesesReglasObjetivo, y);
            if (payloadReglasDinamicas.length) {
                await this.bulkAsignarSinLimite(payloadReglasDinamicas as any[]);
            }
            this.progresoBulkTexto = 'Paso 5/5: Finalizando...';
            this.progresoBulkPct = 92;

            this.cargarReglasCalendario();
            await new Promise(resolve => setTimeout(resolve, 500));
            this.cargarAsignaciones();

            this.progresoBulkTexto = 'Calendario creado exitosamente';
            this.progresoBulkPct = 100;
            this.suprimirAutoOpenCalendario = true;
            this.wizardPreviewAprobada = false;
            this.wizardPreviewDesactualizada = false;

            setTimeout(() => {
                const reglasMsg = this.wizardReglasTurnoModulo.length
                    ? `\n✓ Reglas automáticas aplicadas: ${reglasAplicadas}${reglasOmitidasSinTurnoDestino ? `\n⚠ Sin turno destino equivalente: ${reglasOmitidasSinTurnoDestino}` : ''}`
                    : '';
                const reglasMesesMsg = this.wizardReglasTurnoModulo.length
                    ? `\n✓ Meses de reglas: ${this.getMesesAplicacionReglasLabel()}`
                    : '';
                const fallosMsg = fallosModulosExtra.length
                    ? `\n⚠ Módulos extra no aplicados en ${fallosModulosExtra.length} caso(s): ${fallosModulosExtra
                        .slice(0, 4)
                        .map((f) => {
                            const agente = this.agentes.find((a) => a.id === f.agenteId);
                            const nombre = agente ? `${agente.nombre} ${agente.apellido || ''}`.trim() : `Operador #${f.agenteId}`;
                            const moduloLabel = this.calendarModules.find((m) => m.key === f.modulo)?.label || f.modulo;
                            return `${nombre} (${moduloLabel}, ${this.getMonthName(f.mes)})`;
                        })
                        .join('; ')}${fallosModulosExtra.length > 4 ? '...' : ''}`
                    : '';
                const coberturaMsg = planTurnos.totalDias > 0
                    ? `\n✓ Cobertura objetivo diaria: ${planTurnos.diasConObjetivoCumplido}/${planTurnos.totalDias}`
                    : '\n✓ Cobertura objetivo diaria: no aplica (sin operadores base).';
                const autoMsg = `\n✓ Turnos autocompletados para cubrir huecos: ${planTurnos.autocompletados}`;
                const supervisoresMsg = planSupervisores.payload.length
                    ? `\n✓ Turnos de supervisores (O/V): ${planSupervisores.payload.length}`
                    : '';
                const supervisoresCountMsg = supervisoresIds.length
                    ? `\n✓ Supervisores configurados: ${supervisoresIds.length}`
                    : '';
                const supervisoresWarnMsg = planSupervisores.advertencias.length
                    ? `\n⚠ ${planSupervisores.advertencias.join(' | ')}`
                    : '';
                const moduloMinMsg = `\n✓ Ajustes para mínimo de módulos (${planModulos.minimoObjetivo}): ${planModulos.ajustesAplicados}`;
                const coberturaWarn = planTurnos.diasConCoberturaInsuficiente > 0
                    ? `\n⚠ Días con cobertura insuficiente: ${planTurnos.diasConCoberturaInsuficiente}`
                    : '';
                const franjaWarn = planTurnos.diasConFranjasSinCobertura > 0
                    ? `\n⚠ Días con franja por debajo del objetivo: ${planTurnos.diasConFranjasSinCobertura}`
                    : '';
                alert(
                    `Calendario creado exitosamente.\n\n`
                    + `✓ ${operadoresIds.length} operadores configurados\n`
                    + supervisoresCountMsg
                    + `\n✓ Módulos extra aplicados`
                    + coberturaMsg
                    + autoMsg
                    + supervisoresMsg
                    + moduloMinMsg
                    + coberturaWarn
                    + franjaWarn
                    + supervisoresWarnMsg
                    + reglasMesesMsg
                    + reglasMsg
                    + fallosMsg,
                );
                this.cerrarModalCrearCalendario();
            }, 1000);

        } catch (err) {
            console.error('Error al crear calendario:', err);
            alert('Hubo un error al crear el calendario. Verifique la consola para más detalles.');
        } finally {
            setTimeout(() => {
                this.creandoCalendario = false;
                this.mostrandoProgresoBulk = false;
            }, 1500);
        }
    }
}
