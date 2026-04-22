import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Agente, AsignacionCalendario, CalendarModule, FranjaHoraria, Turno } from '../../core/models/models';
import { AgentesService } from '../../core/services/agentes.service';
import { AsignacionesCalendarioService } from '../../core/services/asignaciones-calendario.service';
import { AsignacionesService } from '../../core/services/asignaciones.service';
import { FranjasHorariasService } from '../../core/services/franjas-horarias.service';
import { OperatorOrderService } from '../../core/services/operator-order.service';
import { TurnosService } from '../../core/services/turnos.service';
import { CALENDAR_MODULES, DEFAULT_CALENDAR_MODULE } from '../../core/models/calendar-modules';
import { contrastTextColor } from '../../shared/color-utils';
import { combineCodesByInitial, deduplicateInitials } from '../../shared/utils/turno-code-parser';

const MONTHS_ES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const WEEKDAY_MIN_ES = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

const MODULE_RENDER_PRIORITY: CalendarModule[] = [
    DEFAULT_CALENDAR_MODULE,
    'supervisores',
    'sobretiempos',
    'subsistencias',
    'vacaciones',
    'bitacora',
    'reclamos_en_linea',
    'servicios_en_linea',
];

type DayMeta = {
    day: number;
    weekdayMin: string;
    weekend: boolean;
};

type AnnualCellInfo = {
    codigo: string;
    color: string;
    textColor: string;
    tooltip: string;
    hasData: boolean;
    multiModule: boolean;
};

type AnnualRow = {
    agente: Agente;
    diasConAsignacion: number;
    infos: AnnualCellInfo[];
};

type AnnualMonthSummary = {
    operadores: number;
    totalCeldas: number;
    celdasConAsignacion: number;
    cobertura: number;
};

type AnnualFranjaRow = {
    franja: FranjaHoraria;
    counts: number[];
    promedio: number;
    minimo: number;
    maximo: number;
};

@Component({
    selector: 'app-asignacion-anual',
    standalone: true,
    imports: [CommonModule, FormsModule, RouterModule],
    templateUrl: './asignacion-anual.component.html',
    styleUrls: ['./asignacion-anual.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AsignacionAnualComponent implements OnInit {
    readonly months = Array.from({ length: 12 }, (_, i) => i + 1);
    readonly pageSizeOptions = [15, 25, 40, 60, 80];
    readonly minMesesIniciales = 3;

    anioVistaAnual = new Date().getFullYear();
    mesVista = new Date().getMonth() + 1;
    vistaModo: 'mes' | 'anual' = 'mes';
    mostrarSoloActivos = false;
    busquedaOperador = '';
    pageSize = 15;
    currentPage = 1;
    resaltarFinDeSemanaPro = true;
    filtroModuloLeyenda: CalendarModule | '' = '';
    mesExpandidoAnual = new Date().getMonth() + 1;

    cargandoVistaAnual = false;
    cargandoMesesProgresivo = false;
    errorCarga = '';
    mesesRenderizados = 1;
    moduloRetorno: CalendarModule = DEFAULT_CALENDAR_MODULE;

    agentes: Agente[] = [];
    agentesPorId: Record<number, Agente> = {};
    agentesActivosPorId: Record<number, boolean> = {};
    turnosPorId: Record<number, Turno> = {};
    reglasCalendarioTodos: AsignacionCalendario[] = [];
    franjas: FranjaHoraria[] = [];
    franjasLoading = false;

    asignacionesAnualesTurnos: Record<string, number | null> = {};
    asignacionesAnualesModulosPorDia: Record<string, CalendarModule[]> = {};
    asignacionesAnualesTurnosPorModulo: Partial<Record<CalendarModule, Record<string, number | null>>> = {};

    rowsPorMes: Record<number, AnnualRow[]> = {};
    franjasPorMes: Record<number, AnnualFranjaRow[]> = {};
    resumenPorMes: Record<number, AnnualMonthSummary> = {};
    modulosConDatos = new Set<CalendarModule>();
    vistaDetalleMes: Record<number, 'turnos' | 'franjas'> = {};

    private annualDataLoadedYear: number | null = null;
    private annualTurnoInfoCache: Record<string, AnnualCellInfo> = {};
    private daysInMonthByYearMonthCache: Record<string, number[]> = {};
    private dayMetaByYearMonthCache: Record<string, DayMeta[]> = {};
    private progressiveRenderToken = 0;

    constructor(
        private route: ActivatedRoute,
        private router: Router,
        private agentesService: AgentesService,
        private turnosService: TurnosService,
        private asignacionesService: AsignacionesService,
        private asignacionesCalendarioService: AsignacionesCalendarioService,
        private franjasHorariasService: FranjasHorariasService,
        private operatorOrderService: OperatorOrderService,
        private cdr: ChangeDetectorRef,
    ) { }

    async ngOnInit(): Promise<void> {
        const year = Number(this.route.snapshot.queryParamMap.get('anio'));
        if (Number.isFinite(year) && year >= 2020 && year <= 2100) {
            this.anioVistaAnual = Math.trunc(year);
        }

        const from = (this.route.snapshot.queryParamMap.get('from') || '').trim().toLowerCase() as CalendarModule;
        if (CALENDAR_MODULES.some((m) => m.key === from)) {
            this.moduloRetorno = from;
        }

        const view = (this.route.snapshot.queryParamMap.get('view') || '').trim().toLowerCase();
        if (view === 'anual') {
            this.vistaModo = 'anual';
        }

        try {
            this.errorCarga = '';
            await this.cargarDatosBase();
            await this.cargarAsignacionesAnualesTurnos(this.anioVistaAnual);
            this.actualizarVistaDesdeEstadoAnual();
        } catch (error) {
            console.error(error);
            this.errorCarga = 'No se pudo inicializar la vista anual. Intente recargar.';
            this.franjasLoading = false;
            this.cdr.markForCheck();
        }
    }

    get mesesRender(): number[] {
        return this.vistaModo === 'anual'
            ? this.months.slice(0, this.mesesRenderizados)
            : [this.mesVista];
    }

    get agentesFiltrados(): Agente[] {
        const filtro = this.busquedaOperador.trim().toLowerCase();
        return this.agentes.filter((agente) => {
            if (this.mostrarSoloActivos && !agente.activo) {
                return false;
            }
            if (!filtro) {
                return true;
            }
            const nombre = `${agente.nombre || ''} ${agente.apellido || ''}`.trim().toLowerCase();
            const legajo = String(agente.legajo || '').trim().toLowerCase();
            return nombre.includes(filtro) || legajo.includes(filtro);
        });
    }

    get totalAgentesFiltrados(): number {
        return this.agentesFiltrados.length;
    }

    get totalAgentesActivosFiltrados(): number {
        return this.agentesFiltrados.filter((agente) => !!agente.activo).length;
    }

    get totalPaginas(): number {
        return Math.max(1, Math.ceil(this.totalAgentesFiltrados / this.pageSize));
    }

    get indiceInicioPaginacion(): number {
        if (!this.totalAgentesFiltrados) {
            return 0;
        }
        return (this.currentPage - 1) * this.pageSize;
    }

    get indiceFinPaginacion(): number {
        if (!this.totalAgentesFiltrados) {
            return 0;
        }
        return Math.min(this.indiceInicioPaginacion + this.pageSize, this.totalAgentesFiltrados);
    }

    get agentesPaginados(): Agente[] {
        if (!this.totalAgentesFiltrados) {
            return [];
        }
        const inicio = this.indiceInicioPaginacion;
        const fin = this.indiceFinPaginacion;
        return this.agentesFiltrados.slice(inicio, fin);
    }

    get totalCeldasVisibles(): number {
        return this.mesesRender.reduce((acc, mes) => acc + (this.resumenPorMes[mes]?.totalCeldas || 0), 0);
    }

    get totalCeldasAsignadasVisibles(): number {
        return this.mesesRender.reduce((acc, mes) => acc + (this.resumenPorMes[mes]?.celdasConAsignacion || 0), 0);
    }

    get coberturaGlobalVisible(): number {
        const total = this.totalCeldasVisibles;
        if (!total) {
            return 0;
        }
        return Number(((this.totalCeldasAsignadasVisibles / total) * 100).toFixed(1));
    }

    get leyendaModulos(): Array<{ key: CalendarModule; label: string; color: string; textColor: string; activo: boolean; seleccionado: boolean }> {
        return CALENDAR_MODULES.map((modulo) => {
            const color = this.getModuloColorAnual(modulo.key);
            return {
                key: modulo.key,
                label: modulo.label,
                color,
                textColor: contrastTextColor(color),
                activo: this.modulosConDatos.has(modulo.key),
                seleccionado: this.filtroModuloLeyenda === modulo.key,
            };
        });
    }

    volverCalendario(): void {
        this.router.navigate(['/asignacion', this.moduloRetorno]);
    }

    async recargarVistaAnual(): Promise<void> {
        this.annualDataLoadedYear = null;
        this.limpiarEstadoVistaAnual();
        await this.cargarAsignacionesAnualesTurnos(this.anioVistaAnual);
        this.actualizarVistaDesdeEstadoAnual();
    }

    async onCambioAnioVistaAnual(value: number): Promise<void> {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }
        const nextYear = Math.max(2020, Math.min(2100, parsed));
        if (nextYear === this.anioVistaAnual && this.annualDataLoadedYear === nextYear) {
            return;
        }
        this.anioVistaAnual = nextYear;
        this.currentPage = 1;
        this.limpiarEstadoVistaAnual();
        await this.cargarAsignacionesAnualesTurnos(this.anioVistaAnual);
        this.actualizarVistaDesdeEstadoAnual();
    }

    onCambioVistaModo(value: 'mes' | 'anual'): void {
        const modo = value === 'anual' ? 'anual' : 'mes';
        if (modo === this.vistaModo) {
            return;
        }
        this.vistaModo = modo;
        this.currentPage = 1;
        if (modo === 'anual') {
            this.mesExpandidoAnual = this.mesVista;
            this.iniciarRenderProgresivoMeses();
            return;
        }
        this.cancelarRenderProgresivoMeses();
        this.mesesRenderizados = 1;
        this.reconstruirFilasVisibles();
    }

    onCambioMesVista(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed)) {
            return;
        }
        const nextMonth = Math.max(1, Math.min(12, parsed));
        if (nextMonth === this.mesVista) {
            return;
        }
        this.mesVista = nextMonth;
        this.mesExpandidoAnual = nextMonth;
        if (this.vistaModo === 'mes') {
            this.reconstruirFilasVisibles();
        }
    }

    onCambioBusquedaOperador(value: string): void {
        this.busquedaOperador = String(value || '');
        this.currentPage = 1;
        this.reconstruirFilasVisibles();
    }

    onCambioSoloActivos(value: boolean): void {
        this.mostrarSoloActivos = !!value;
        this.currentPage = 1;
        this.reconstruirFilasVisibles();
    }

    onCambioResaltarFinDeSemanaPro(value: boolean): void {
        this.resaltarFinDeSemanaPro = !!value;
        this.cdr.markForCheck();
    }

    toggleFiltroModuloLeyenda(modulo: CalendarModule): void {
        this.filtroModuloLeyenda = this.filtroModuloLeyenda === modulo ? '' : modulo;
        this.annualTurnoInfoCache = {};
        this.reconstruirFilasVisibles();
    }

    limpiarFiltroModuloLeyenda(): void {
        if (!this.filtroModuloLeyenda) {
            return;
        }
        this.filtroModuloLeyenda = '';
        this.annualTurnoInfoCache = {};
        this.reconstruirFilasVisibles();
    }

    onCambioTamanoPagina(value: number): void {
        const parsed = Math.trunc(Number(value));
        if (!Number.isFinite(parsed) || parsed <= 0) {
            return;
        }
        this.pageSize = parsed;
        this.currentPage = 1;
        this.reconstruirFilasVisibles();
    }

    paginaAnterior(): void {
        this.currentPage = Math.max(1, this.currentPage - 1);
        this.reconstruirFilasVisibles();
    }

    paginaSiguiente(): void {
        this.currentPage = Math.min(this.totalPaginas, this.currentPage + 1);
        this.reconstruirFilasVisibles();
    }

    private limpiarEstadoVistaAnual(): void {
        this.cancelarRenderProgresivoMeses();
        this.asignacionesAnualesTurnos = {};
        this.asignacionesAnualesModulosPorDia = {};
        this.asignacionesAnualesTurnosPorModulo = {};
        this.rowsPorMes = {};
        this.franjasPorMes = {};
        this.resumenPorMes = {};
        this.modulosConDatos = new Set<CalendarModule>();
        this.annualTurnoInfoCache = {};
        this.dayMetaByYearMonthCache = {};
        this.daysInMonthByYearMonthCache = {};
        this.mesesRenderizados = 1;
    }

    private actualizarVistaDesdeEstadoAnual(): void {
        this.reconstruirFilasVisibles();
        if (this.vistaModo === 'anual') {
            this.iniciarRenderProgresivoMeses();
        }
    }

    trackByMonth(index: number, month: number): number {
        return month;
    }

    trackByDay(index: number, day: number): number {
        return day;
    }

    trackByAgenteRow(index: number, row: AnnualRow): number {
        return row.agente.id;
    }

    trackByFranja(index: number, row: AnnualFranjaRow): number {
        return row.franja.id;
    }

    setVistaDetalleMes(mes: number, vista: 'turnos' | 'franjas'): void {
        if (this.vistaDetalleMes[mes] === vista) {
            return;
        }
        this.vistaDetalleMes[mes] = vista;
        this.cdr.markForCheck();
    }

    isVistaDetalleMes(mes: number, vista: 'turnos' | 'franjas'): boolean {
        return (this.vistaDetalleMes[mes] || 'turnos') === vista;
    }

    setMesExpandidoAnual(mes: number): void {
        if (this.mesExpandidoAnual === mes) {
            return;
        }
        this.mesExpandidoAnual = mes;
        this.reconstruirFilasVisibles();
    }

    isMesExpandido(mes: number): boolean {
        if (this.vistaModo !== 'anual') {
            return true;
        }
        return this.mesExpandidoAnual === mes;
    }

    isFiltroModuloLeyendaActivo(modulo: CalendarModule): boolean {
        return this.filtroModuloLeyenda === modulo;
    }

    getMonthName(month: number): string {
        return MONTHS_ES[month - 1];
    }

    getWeekdayMin(month: number, day: number): string {
        const meta = this.getDaysMeta(month)[day - 1];
        return meta?.weekdayMin || '';
    }

    esFinDeSemana(month: number, day: number): boolean {
        const meta = this.getDaysMeta(month)[day - 1];
        return !!meta?.weekend;
    }

    getDaysMeta(month: number): DayMeta[] {
        const key = `${this.anioVistaAnual}-${month}`;
        const cached = this.dayMetaByYearMonthCache[key];
        if (cached) {
            return cached;
        }

        const days = this.getDaysInMonth(month);
        const meta = days.map((day) => {
            const dow = new Date(this.anioVistaAnual, month - 1, day).getDay();
            return {
                day,
                weekdayMin: WEEKDAY_MIN_ES[dow],
                weekend: dow === 0 || dow === 6,
            };
        });

        this.dayMetaByYearMonthCache[key] = meta;
        return meta;
    }

    getRowsMes(month: number): AnnualRow[] {
        return this.rowsPorMes[month] || [];
    }

    getResumenMes(month: number): AnnualMonthSummary {
        return this.resumenPorMes[month] || {
            operadores: 0,
            totalCeldas: 0,
            celdasConAsignacion: 0,
            cobertura: 0,
        };
    }

    getFranjasMes(month: number): AnnualFranjaRow[] {
        return this.franjasPorMes[month] || [];
    }

    getNombreAgente(agente: Agente): string {
        return `${agente.nombre || ''} ${agente.apellido || ''}`.trim();
    }

    esAgenteActivo(agenteId: number): boolean {
        return this.agentesActivosPorId[agenteId] !== false;
    }

    private iniciarRenderProgresivoMeses(): void {
        const token = ++this.progressiveRenderToken;
        this.cargandoMesesProgresivo = true;
        this.mesesRenderizados = Math.min(this.minMesesIniciales, this.months.length);
        const mesesVisibles = this.months.slice(0, this.mesesRenderizados);
        if (!mesesVisibles.includes(this.mesExpandidoAnual)) {
            this.mesExpandidoAnual = mesesVisibles[0] || 1;
        }
        this.reconstruirFilasVisibles();

        const step = () => {
            if (token !== this.progressiveRenderToken || this.vistaModo !== 'anual') {
                this.cargandoMesesProgresivo = false;
                return;
            }
            if (this.mesesRenderizados >= this.months.length) {
                this.cargandoMesesProgresivo = false;
                this.reconstruirFilasVisibles();
                return;
            }
            this.mesesRenderizados += 1;
            this.reconstruirFilasVisibles();
            this.cdr.markForCheck();
            requestAnimationFrame(step);
        };

        requestAnimationFrame(step);
    }

    private cancelarRenderProgresivoMeses(): void {
        this.progressiveRenderToken += 1;
        this.cargandoMesesProgresivo = false;
    }

    private async cargarDatosBase(): Promise<void> {
        const requestsReglas = CALENDAR_MODULES.map((m) =>
            firstValueFrom(this.asignacionesCalendarioService.getActivas(m.key)),
        );
        const requestsTurnos = CALENDAR_MODULES.map((m) =>
            firstValueFrom(this.turnosService.getAll(m.key)),
        );

        this.franjasLoading = true;

        const [agentesRaw, turnosRaw, reglasPorModulo, franjasRaw] = await Promise.all([
            firstValueFrom(this.agentesService.getAll()),
            Promise.all(requestsTurnos),
            Promise.all(requestsReglas),
            firstValueFrom(this.franjasHorariasService.getAll(true)).catch(() => [] as FranjaHoraria[]),
        ]);

        const ordenados = this.operatorOrderService.sortAgentes(agentesRaw);
        const activosPorId: Record<number, boolean> = {};
        const agentesPorId: Record<number, Agente> = {};
        for (const agente of ordenados) {
            activosPorId[agente.id] = !!agente.activo;
            agentesPorId[agente.id] = agente;
        }

        const turnosPorId: Record<number, Turno> = {};
        for (const lista of turnosRaw) {
            for (const turno of lista) {
                turnosPorId[turno.id] = turno;
            }
        }

        this.agentesActivosPorId = activosPorId;
        this.agentesPorId = agentesPorId;
        this.agentes = ordenados;
        this.turnosPorId = turnosPorId;
        this.reglasCalendarioTodos = reglasPorModulo.reduce<AsignacionCalendario[]>((acc, lista) => {
            if (Array.isArray(lista)) {
                acc.push(...lista);
            }
            return acc;
        }, []);
        this.franjas = [...(franjasRaw || [])].sort((a, b) => Number(a.orden || 0) - Number(b.orden || 0));
        this.franjasLoading = false;
        this.currentPage = 1;
        this.reconstruirFilasVisibles();
    }

    private async cargarAsignacionesAnualesTurnos(anio: number): Promise<void> {
        if (this.annualDataLoadedYear === anio && Object.keys(this.asignacionesAnualesTurnos).length > 0) {
            return;
        }

        this.cargandoVistaAnual = true;
        this.errorCarga = '';
        this.asignacionesAnualesTurnos = {};
        this.asignacionesAnualesModulosPorDia = {};
        this.asignacionesAnualesTurnosPorModulo = {};
        this.modulosConDatos = new Set<CalendarModule>();
        this.annualTurnoInfoCache = {};

        try {
            const modulosAnuales: CalendarModule[] = CALENDAR_MODULES.map((m) => m.key);
            const requests = this.months.map((mes) =>
                firstValueFrom(this.asignacionesService.getMensualConsolidado(anio, mes))
                    .then((respuesta) => ({ mes, respuesta })),
            );

            const results = await Promise.all(requests);

            for (const { mes, respuesta } of results) {
                const horasPorModulo = respuesta?.horas_por_modulo || {};

                for (const modulo of modulosAnuales) {
                    const lista = (horasPorModulo[modulo] || []) as any[];
                    const mapaModulo: Record<string, number | null> = this.asignacionesAnualesTurnosPorModulo[modulo] || {};

                    for (const asig of lista) {
                        const agenteId = Number(asig.agente_id);
                        const dia = Number(asig.dia);
                        const key = `${agenteId}-${anio}-${mes}-${dia}`;
                        const turnoId = Number(asig.turno_id || 0) || null;

                        this.mergeTurnoMapEntry(mapaModulo, key, turnoId);

                        if (modulo === DEFAULT_CALENDAR_MODULE) {
                            this.mergeTurnoMapEntry(this.asignacionesAnualesTurnos, key, turnoId);
                            if (turnoId) {
                                this.modulosConDatos.add(DEFAULT_CALENDAR_MODULE);
                            }
                            continue;
                        }

                        if (!this.tieneContenidoAsignacionModulo(modulo, asig)) {
                            continue;
                        }

                        if (!this.asignacionesAnualesModulosPorDia[key]) {
                            this.asignacionesAnualesModulosPorDia[key] = [];
                        }
                        if (!this.asignacionesAnualesModulosPorDia[key].includes(modulo)) {
                            this.asignacionesAnualesModulosPorDia[key].push(modulo);
                        }
                        this.modulosConDatos.add(modulo);
                    }

                    this.asignacionesAnualesTurnosPorModulo[modulo] = mapaModulo;
                }
            }

            for (const key of Object.keys(this.asignacionesAnualesModulosPorDia)) {
                const modulos = this.asignacionesAnualesModulosPorDia[key] || [];
                if (modulos.includes('vacaciones')) {
                    this.asignacionesAnualesModulosPorDia[key] = ['vacaciones'];
                }
            }

            this.annualDataLoadedYear = anio;
            this.reconstruirFilasVisibles();
        } catch (error) {
            console.error(error);
            this.errorCarga = 'No se pudo cargar la información anual. Verifique conexión o recargue la vista.';
            this.rowsPorMes = {};
            this.franjasPorMes = {};
            this.resumenPorMes = {};
        } finally {
            this.cargandoVistaAnual = false;
            this.cdr.markForCheck();
        }
    }

    private reconstruirFilasVisibles(): void {
        const meses = this.mesesRender;
        const agentes = this.agentesPaginados;
        const rowsNext: Record<number, AnnualRow[]> = {};
        const franjasNext: Record<number, AnnualFranjaRow[]> = {};
        const resumenNext: Record<number, AnnualMonthSummary> = {};

        for (const mes of meses) {
            const dias = this.getDaysInMonth(mes);
            let celdasConAsignacion = 0;

            const esMesDetalle = this.vistaModo === 'mes' || this.isMesExpandido(mes);
            let rows: AnnualRow[] = [];

            if (esMesDetalle) {
                rows = agentes.map((agente) => {
                    const infos = dias.map((dia) => this.getTurnoInfoAnual(agente.id, mes, dia));
                    const diasConAsignacion = infos.filter((info) => info.hasData).length;
                    celdasConAsignacion += diasConAsignacion;
                    return {
                        agente,
                        diasConAsignacion,
                        infos,
                    };
                });
            } else {
                for (const agente of agentes) {
                    for (const dia of dias) {
                        if (this.tieneDataCeldaAnual(agente.id, mes, dia)) {
                            celdasConAsignacion += 1;
                        }
                    }
                }
            }

            const totalCeldas = agentes.length * dias.length;
            resumenNext[mes] = {
                operadores: agentes.length,
                totalCeldas,
                celdasConAsignacion,
                cobertura: totalCeldas ? Number(((celdasConAsignacion / totalCeldas) * 100).toFixed(1)) : 0,
            };
            rowsNext[mes] = rows;
            franjasNext[mes] = esMesDetalle
                ? this.calcularCoberturaFranjasMes(agentes, mes, dias)
                : [];
        }

        this.rowsPorMes = rowsNext;
        this.franjasPorMes = franjasNext;
        this.resumenPorMes = resumenNext;
        this.cdr.markForCheck();
    }

    private tieneDataCeldaAnual(agenteId: number, mes: number, dia: number): boolean {
        const modulosAsignadosTotales = this.getModulosAsignadosFecha(agenteId, mes, dia);
        const modulosAsignados = this.filtroModuloLeyenda
            ? modulosAsignadosTotales.filter((modulo) => modulo === this.filtroModuloLeyenda)
            : modulosAsignadosTotales;
        return this.getTurnoCodigoAnual(agenteId, mes, dia, modulosAsignados) !== '—';
    }

    getDaysInMonth(month: number): number[] {
        const key = `${this.anioVistaAnual}-${month}`;
        const cached = this.daysInMonthByYearMonthCache[key];
        if (cached) {
            return cached;
        }
        const days = new Date(this.anioVistaAnual, month, 0).getDate();
        const generated = Array.from({ length: days }, (_, i) => i + 1);
        this.daysInMonthByYearMonthCache[key] = generated;
        return generated;
    }

    private mergeTurnoMapEntry(target: Record<string, number | null>, key: string, turnoId: number | null): void {
        if (!(key in target)) {
            target[key] = turnoId;
            return;
        }

        const prev = target[key];
        if (prev != null && turnoId == null) {
            return;
        }
        if (prev == null && turnoId == null) {
            return;
        }

        target[key] = turnoId;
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

    private getKeyAnual(agenteId: number, mes: number, dia: number): string {
        return `${agenteId}-${this.anioVistaAnual}-${mes}-${dia}`;
    }

    private getModuloInicial(modulo: CalendarModule): string {
        const iniciales: Record<string, string> = {
            turnos: 'T',
            supervisores: 'SP',
            reclamos_en_linea: 'R',
            bitacora: 'B',
            servicios_en_linea: 'S',
            vacaciones: 'V',
            sobretiempos: 'ST',
            subsistencias: 'SU',
        };
        return iniciales[modulo] || modulo.charAt(0).toUpperCase();
    }

    private getModuloColorAnual(modulo: CalendarModule): string {
        const colors: Record<string, string> = {
            turnos: '#2563eb',
            supervisores: '#1d4ed8',
            reclamos_en_linea: '#dc2626',
            bitacora: '#64748b',
            servicios_en_linea: '#059669',
            vacaciones: '#f59e0b',
            sobretiempos: '#7c3aed',
            subsistencias: '#0f766e',
        };
        return colors[modulo] || '#64748b';
    }

    private getModuloLabel(modulo: CalendarModule): string {
        return CALENDAR_MODULES.find((m) => m.key === modulo)?.label || modulo;
    }

    private deduplicarIniciales(value: string): string {
        return deduplicateInitials(value);
    }

    private getTurnoColor(turnoId: number | null | undefined): string {
        if (!turnoId) {
            return '';
        }
        const turno = this.turnosPorId[turnoId];
        return String(turno?.color || '').trim();
    }

    private calcularCoberturaFranjasMes(agentes: Agente[], mes: number, dias: number[]): AnnualFranjaRow[] {
        if (!this.franjas.length || !dias.length) {
            return [];
        }

        return this.franjas.map((franja) => {
            const counts = dias.map((dia) => this.contarCoberturaFranjaDia(agentes, mes, dia, franja));
            const total = counts.reduce((acc, value) => acc + value, 0);
            return {
                franja,
                counts,
                promedio: counts.length ? Number((total / counts.length).toFixed(1)) : 0,
                minimo: counts.length ? Math.min(...counts) : 0,
                maximo: counts.length ? Math.max(...counts) : 0,
            };
        });
    }

    private contarCoberturaFranjaDia(agentes: Agente[], mes: number, dia: number, franja: FranjaHoraria): number {
        let total = 0;

        for (const agente of agentes) {
            if (this.esSupervisorAgente(agente.id)) {
                continue;
            }

            if (this.tieneVacacionesEnFechaAnual(agente.id, mes, dia)) {
                continue;
            }

            const turnoId = this.getTurnoIdParaFranja(agente.id, mes, dia);
            if (!turnoId) {
                continue;
            }

            const turno = this.turnosPorId[turnoId];
            const turnoInicio = this.normalizarHora(turno?.hora_inicio);
            const turnoFin = this.normalizarHora(turno?.hora_fin);
            const franjaInicio = this.normalizarHora(franja?.hora_inicio);
            const franjaFin = this.normalizarHora(franja?.hora_fin);

            if (!turnoInicio || !turnoFin || !franjaInicio || !franjaFin) {
                continue;
            }

            if (this.turnoSolapaFranja(turnoInicio, turnoFin, franjaInicio, franjaFin)) {
                total += 1;
            }
        }

        return total;
    }

    private getTurnoIdParaFranja(agenteId: number, mes: number, dia: number): number | null {
        const key = this.getKeyAnual(agenteId, mes, dia);

        if (!this.filtroModuloLeyenda || this.filtroModuloLeyenda === DEFAULT_CALENDAR_MODULE) {
            return this.asignacionesAnualesTurnos[key] ?? null;
        }

        if (this.filtroModuloLeyenda === 'vacaciones') {
            return null;
        }

        return this.asignacionesAnualesTurnosPorModulo[this.filtroModuloLeyenda]?.[key] ?? null;
    }

    private esSupervisorAgente(agenteId: number): boolean {
        const agente = this.agentesPorId[agenteId];
        const habilitados = (agente?.calendarios_habilitados || [])
            .map((item: any) => String(item || '').trim().toLowerCase());
        return habilitados.includes('supervisores');
    }

    private tieneVacacionesEnFechaAnual(agenteId: number, mes: number, dia: number): boolean {
        const key = this.getKeyAnual(agenteId, mes, dia);
        const vacTurno = this.asignacionesAnualesTurnosPorModulo.vacaciones?.[key] ?? null;
        if (vacTurno != null && vacTurno !== 0) {
            return true;
        }
        const modulos = this.asignacionesAnualesModulosPorDia[key] || [];
        return modulos.includes('vacaciones');
    }

    private normalizarHora(value: string | null | undefined): string {
        const raw = String(value || '').trim();
        if (!raw) {
            return '';
        }
        return raw.slice(0, 5);
    }

    private toMinutes(timeStr: string): number {
        const [hh, mm] = String(timeStr || '').split(':').map(Number);
        if (!Number.isFinite(hh) || !Number.isFinite(mm)) {
            return 0;
        }
        return hh * 60 + mm;
    }

    private turnoSolapaFranja(
        turnoInicio: string,
        turnoFin: string,
        franjaInicio: string,
        franjaFin: string,
    ): boolean {
        const D = 1440;
        const ti = this.toMinutes(turnoInicio);
        const tf = this.toMinutes(turnoFin);
        const fi = this.toMinutes(franjaInicio);
        const ff = this.toMinutes(franjaFin);

        const tIntervals: [number, number][] = tf > ti ? [[ti, tf]] : [[ti, D], [0, tf]];
        const fIntervals: [number, number][] = ff > fi ? [[fi, ff]] : [[fi, D], [0, ff]];

        for (const [ta, tb] of tIntervals) {
            for (const [fa, fb] of fIntervals) {
                if (ta < fb && fa < tb) {
                    return true;
                }
            }
        }

        return false;
    }

    private combinarCodigosPorInicial(codigos: string[]): string {
        return combineCodesByInitial(codigos);
    }

    private getModulosAsignadosFecha(agenteId: number, mes: number, dia: number): CalendarModule[] {
        if (!this.esAgenteActivo(agenteId)) {
            return [];
        }
        const key = this.getKeyAnual(agenteId, mes, dia);
        const modulos = new Set<CalendarModule>(this.asignacionesAnualesModulosPorDia[key] || []);
        if (modulos.has('vacaciones')) {
            return ['vacaciones'];
        }
        const turnoIdDefault = this.asignacionesAnualesTurnos[key];
        if (turnoIdDefault != null) {
            modulos.add(DEFAULT_CALENDAR_MODULE);
        }
        return this.ordenarModulosParaCelda(Array.from(modulos));
    }

    private ordenarModulosParaCelda(modulos: CalendarModule[]): CalendarModule[] {
        if (!modulos.length) {
            return [];
        }

        const unique = Array.from(new Set(modulos));
        if (unique.includes('vacaciones')) {
            return ['vacaciones'];
        }

        const ordered = [...unique].sort((a, b) => {
            const idxA = MODULE_RENDER_PRIORITY.indexOf(a);
            const idxB = MODULE_RENDER_PRIORITY.indexOf(b);
            return idxA - idxB;
        });

        return ordered;
    }

    private limitarModulosBicolor(modulos: CalendarModule[]): CalendarModule[] {
        const ordered = this.ordenarModulosParaCelda(modulos);
        if (ordered.length <= 2) {
            return ordered;
        }
        return ordered.slice(0, 2);
    }

    private getTurnoCodigoAnual(
        agenteId: number,
        mes: number,
        dia: number,
        modulosAsignadosInput?: CalendarModule[],
    ): string {
        if (!this.esAgenteActivo(agenteId)) {
            return '—';
        }

        const key = this.getKeyAnual(agenteId, mes, dia);
        const modulosAsignados = modulosAsignadosInput
            ? [...modulosAsignadosInput]
            : this.getModulosAsignadosFecha(agenteId, mes, dia);
        const turnoIdDefault = this.asignacionesAnualesTurnos[key];

        if (!modulosAsignados.length) {
            return '—';
        }

        if (modulosAsignados.includes('vacaciones')) {
            const turnoVacacionesId = this.asignacionesAnualesTurnosPorModulo.vacaciones?.[key] ?? turnoIdDefault;
            const turnoVacaciones = turnoVacacionesId ? this.turnosPorId[turnoVacacionesId] : null;
            return this.deduplicarIniciales(turnoVacaciones?.codigo || '') || 'V';
        }

        const codigos: string[] = [];

        if (turnoIdDefault) {
            const codeDefault = this.deduplicarIniciales(this.turnosPorId[turnoIdDefault]?.codigo || '');
            if (codeDefault) {
                codigos.push(codeDefault);
            }
        }

        for (const modulo of modulosAsignados) {
            if (modulo === DEFAULT_CALENDAR_MODULE || modulo === 'vacaciones') {
                continue;
            }
            const turnoIdModulo = this.asignacionesAnualesTurnosPorModulo[modulo]?.[key] ?? null;
            if (turnoIdModulo) {
                const codigoTurno = this.deduplicarIniciales(this.turnosPorId[turnoIdModulo]?.codigo || '');
                if (codigoTurno) {
                    codigos.push(codigoTurno);
                    continue;
                }
            }
            codigos.push(this.getModuloInicial(modulo));
        }

        const codigoFinal = this.combinarCodigosPorInicial(codigos.slice(0, 2));
        if (!codigoFinal) {
            return '—';
        }
        return codigoFinal;
    }

    private buildTooltip(
        agenteId: number,
        mes: number,
        dia: number,
        codigo: string,
        modulosVisibles: CalendarModule[],
        modulosFiltrados: CalendarModule[],
        modulosTotales: CalendarModule[],
    ): string {
        void agenteId;
        const fecha = `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${this.anioVistaAnual}`;
        if (codigo === '—') {
            if (modulosTotales.length > 0 && modulosFiltrados.length === 0) {
                return `${fecha} · Oculto por filtro de calendario`;
            }
            return `${fecha} · Sin asignación`;
        }
        const modulosTxt = modulosVisibles.length
            ? modulosVisibles.map((m) => this.getModuloLabel(m)).join(', ')
            : this.getModuloLabel(DEFAULT_CALENDAR_MODULE);
        const ocultosPorBicolor = Math.max(0, modulosFiltrados.length - modulosVisibles.length);
        const txtOcultos = ocultosPorBicolor > 0
            ? ` · +${ocultosPorBicolor} módulo(s) oculto(s) por límite bicolor`
            : '';
        return `${fecha} · ${codigo} · ${modulosTxt}${txtOcultos}`;
    }

    private getTurnoInfoAnual(agenteId: number, mes: number, dia: number): AnnualCellInfo {
        const key = this.getKeyAnual(agenteId, mes, dia);
        const cacheKey = `${key}|${this.filtroModuloLeyenda || 'todos'}`;
        const cached = this.annualTurnoInfoCache[cacheKey];
        if (cached) {
            return cached;
        }

        const modulosAsignadosTotales = this.getModulosAsignadosFecha(agenteId, mes, dia);
        const modulosFiltrados = this.filtroModuloLeyenda
            ? modulosAsignadosTotales.filter((modulo) => modulo === this.filtroModuloLeyenda)
            : modulosAsignadosTotales;
        const modulosAsignados = this.limitarModulosBicolor(modulosFiltrados);
        const codigo = this.getTurnoCodigoAnual(agenteId, mes, dia, modulosAsignados);
        const turnoIdDefault = this.asignacionesAnualesTurnos[key];
        const multiModule = modulosFiltrados.length > 1;

        const hasData = codigo !== '—';
        let color = '#ffffff';
        let textColor = '#64748b';

        if (modulosAsignados.length) {
            const paleta = modulosAsignados
                .map((modulo) => {
                    if (modulo === DEFAULT_CALENDAR_MODULE) {
                        return this.getTurnoColor(turnoIdDefault) || this.getModuloColorAnual(DEFAULT_CALENDAR_MODULE);
                    }
                    const turnoIdModulo = this.asignacionesAnualesTurnosPorModulo[modulo]?.[key] ?? null;
                    return this.getTurnoColor(turnoIdModulo) || this.getModuloColorAnual(modulo);
                })
                .filter(Boolean) as string[];

            const colores = Array.from(new Set(paleta)).slice(0, 2);
            if (colores.length > 1) {
                const stops = `${colores[0]} 0% 50%, ${colores[1]} 50% 100%`;
                color = `linear-gradient(90deg, ${stops})`;
                textColor = contrastTextColor(color);
            } else if (colores.length === 1) {
                color = colores[0];
                textColor = contrastTextColor(color);
            }
        } else {
            color = '#ffffff';
            textColor = contrastTextColor(color);
        }

        const info: AnnualCellInfo = {
            codigo,
            color,
            textColor,
            tooltip: this.buildTooltip(
                agenteId,
                mes,
                dia,
                codigo,
                modulosAsignados,
                modulosFiltrados,
                modulosAsignadosTotales,
            ),
            hasData,
            multiModule,
        };

        this.annualTurnoInfoCache[cacheKey] = info;
        return info;
    }
}
