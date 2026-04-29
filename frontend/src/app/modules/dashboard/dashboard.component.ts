import { Component, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from '../../core/services/dashboard.service';
import { AgentesService } from '../../core/services/agentes.service';
import { CALENDAR_MODULES } from '../../core/models/calendar-modules';
import {
    Agente,
    DashboardMetricasOperativasFila,
    DashboardMetricasOperativasTotales,
} from '../../core/models/models';

@Component({
    selector: 'app-dashboard',
    templateUrl: 'dashboard.component.html',
    styleUrls: ['./dashboard.component.css'],
    standalone: false
})
export class DashboardComponent implements OnInit {
    resumenMensual: any;
    metricasOperativasFilas: DashboardMetricasOperativasFila[] = [];
    metricasOperativasTotales: Partial<DashboardMetricasOperativasTotales> = {};
    rankingNocturnas: any[] = [];
    rankingModulos: any[] = [];
    readonly calendarModules = CALENDAR_MODULES;
    filtroCalendarioDashboard: string = '';
    comparativoMensual: any[] = [];
    comparativoDiario: any[] = [];
    comparativoOrdenado: any[] = [];
    comparativoVisible: any[] = [];
    acumuladoAnual: any[] = [];
    operadoresMasCambios: any[] = [];
    operadoresMasCambiosEmpresa: any[] = [];
    cargandoDashboard = false;
    errorDashboard = '';
    ultimaActualizacion = '';
    selectedYear: number = new Date().getFullYear();
    selectedMonth: number = new Date().getMonth() + 1;
    months = Array.from({ length: 12 }, (_, i) => i + 1);
    actualizandoDatos = false;
    mensajeActualizacion = '';
    comparativoRango: 6 | 12 = 12;
    tabRanking: 'agentes' | 'modulos' = 'agentes';
    comparativoDiarioMes: number = new Date().getMonth() + 1;
    mostrarComparativoMensual = true;
    readonly comparativoChartWidth = 860;
    readonly comparativoChartHeight = 340;
    readonly comparativoPaddingLeft = 70;
    readonly comparativoPaddingRight = 20;
    readonly comparativoPaddingTop = 20;
    readonly comparativoPaddingBottom = 52;
    readonly comparativoTicks = 4;
    readonly metaAnualDefaultHoras = 2500;
    readonly metaSemanalDefaultHoras = 340;
    readonly multiplicadorLimiteAnual = 1.2;
    readonly umbralRiesgo = 1.1;
    private comparativoMin = 0;
    private comparativoMax = 1;
    private nombresOperadoresPorId: Record<number, string> = {};

    constructor(
        private dashboardService: DashboardService,
        private agentesService: AgentesService,
    ) { }

    ngOnInit(): void {
        void this.cargarDashboard();
    }

    async cargarDashboard(): Promise<void> {
        const modulo = this.filtroCalendarioDashboard || null;

        this.cargandoDashboard = true;
        this.errorDashboard = '';

        try {
            const [
                resumenMensual,
                rankingNocturnas,
                rankingModulos,
                comparativoMensual,
                comparativoDiario,
                acumuladoAnual,
                operadoresMasCambios,
                operadoresMasCambiosEmpresa,
                metricasOperativas,
                agentesCatalogo,
            ] = await Promise.all([
                firstValueFrom(this.dashboardService.getResumenMensual(this.selectedYear, this.selectedMonth)),
                firstValueFrom(this.dashboardService.getRankingNocturnas(this.selectedYear, this.selectedMonth, modulo)),
                firstValueFrom(this.dashboardService.getRankingModulos(this.selectedYear, this.selectedMonth)),
                firstValueFrom(this.dashboardService.getComparativoMensual(this.selectedYear, modulo)),
                firstValueFrom(this.dashboardService.getComparativoDiario(this.selectedYear, this.comparativoDiarioMes, modulo)),
                firstValueFrom(this.dashboardService.getAcumuladoAnual(this.selectedYear)),
                firstValueFrom(this.dashboardService.getOperadoresMasCambios(this.selectedYear, this.selectedMonth)),
                firstValueFrom(this.dashboardService.getOperadoresMasCambiosEmpresa(this.selectedYear, this.selectedMonth)),
                firstValueFrom(this.dashboardService.getMetricasOperativas(this.selectedYear, this.selectedMonth)).catch(() => ({ filas: [], totales: {} })),
                firstValueFrom(this.agentesService.getAll()).catch(() => [] as Agente[]),
            ]);

            this.nombresOperadoresPorId = this.construirNombresOperadoresPorId(agentesCatalogo);

            this.resumenMensual = resumenMensual || {};
            this.rankingNocturnas = rankingNocturnas || [];
            this.rankingModulos = rankingModulos || [];
            this.comparativoMensual = comparativoMensual || [];
            this.prepararComparativo(this.comparativoMensual);
            this.comparativoDiario = comparativoDiario || [];
            this.acumuladoAnual = acumuladoAnual || [];
            this.operadoresMasCambios = operadoresMasCambios || [];
            this.operadoresMasCambiosEmpresa = operadoresMasCambiosEmpresa || [];
            this.metricasOperativasFilas = metricasOperativas?.filas || [];
            this.metricasOperativasTotales = metricasOperativas?.totales || {};
            this.ultimaActualizacion = new Date().toLocaleTimeString('es-EC', {
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch (error) {
            console.error('Error cargando dashboard:', error);
            this.errorDashboard = 'No se pudo cargar la información del dashboard. Intenta recargar.';
        } finally {
            this.cargandoDashboard = false;
        }
    }

    cambiarAnio(): void {
        void this.cargarDashboard();
    }

    cambiarMes(): void {
        this.comparativoDiarioMes = this.selectedMonth;
        void this.cargarDashboard();
    }

    cambiarFiltroCalendario(): void {
        this.comparativoDiarioMes = this.selectedMonth;
        void this.cargarDashboard();
    }

    cambiarComparativoDiarioMes(): void {
        const modulo = this.filtroCalendarioDashboard || null;
        this.dashboardService.getComparativoDiario(this.selectedYear, this.comparativoDiarioMes, modulo).subscribe({
            next: (data) => {
                this.comparativoDiario = data || [];
            },
            error: () => {
                this.comparativoDiario = [];
            },
        });
    }

    actualizarDatos(): void {
        this.actualizandoDatos = true;
        this.mensajeActualizacion = '';

        this.dashboardService.recalcularHoras(this.selectedYear, this.selectedMonth).subscribe({
            next: () => {
                void this.cargarDashboard();
                this.actualizandoDatos = false;
                this.mensajeActualizacion = 'Datos actualizados correctamente.';
            },
            error: (err) => {
                console.error('Error actualizando dashboard:', err);
                this.actualizandoDatos = false;
                this.mensajeActualizacion = 'No se pudo actualizar. Intenta nuevamente.';
            }
        });
    }

    recalcularAcumuladoDashboard(): void {
        this.actualizandoDatos = true;
        this.mensajeActualizacion = '';

        this.dashboardService.recalcularAcumuladoAnual(this.selectedYear).subscribe({
            next: () => {
                void this.cargarDashboard();
                this.actualizandoDatos = false;
                this.mensajeActualizacion = 'Acumulado anual recalculado correctamente.';
            },
            error: (err) => {
                console.error('Error recalculando acumulado anual:', err);
                this.actualizandoDatos = false;
                this.mensajeActualizacion = 'No se pudo recalcular el acumulado anual.';
            },
        });
    }

    getNombreMes(mes: number): string {
        const meses = [
            'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
            'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
        ];
        return meses[(mes || 1) - 1] || String(mes);
    }

    formatHours(value: number): string {
        const totalSecondsRaw = Math.round((value || 0) * 3600);
        const sign = totalSecondsRaw < 0 ? '-' : '';
        const totalSeconds = Math.abs(totalSecondsRaw);
        const hh = Math.floor(totalSeconds / 3600);
        const mm = Math.floor((totalSeconds % 3600) / 60);
        const ss = totalSeconds % 60;
        return `${sign}${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
    }

    getResumenHorasDisplay(): string {
        if (this.resumenMensual?.total_horas_sobretiempos_hms) {
            return this.resumenMensual.total_horas_sobretiempos_hms;
        }
        if (this.resumenMensual?.total_horas_sobretiempos != null) {
            return this.formatHours(Number(this.resumenMensual.total_horas_sobretiempos) || 0);
        }
        if (this.resumenMensual?.total_horas_extras_hms) {
            return this.resumenMensual.total_horas_extras_hms;
        }
        return this.formatHours(Number(this.resumenMensual?.total_horas_extras) || 0);
    }

    getRankingHorasDisplay(item: any): string {
        if (item?.horas_nocturnas_hms) {
            return item.horas_nocturnas_hms;
        }
        return this.formatHours(Number(item?.horas_nocturnas) || 0);
    }

    getRankingTurnosHorasDisplay(item: any): string {
        if (item?.total_horas_hms) {
            return item.total_horas_hms;
        }
        return this.formatHours(Number(item?.total_horas) || 0);
    }

    getMaxRankingNocturnasHoras(): number {
        if (!this.rankingNocturnas?.length) return 0;
        return Math.max(...this.rankingNocturnas.map((item) => Number(item?.horas_nocturnas) || 0));
    }

    getRankingNocturnasPercent(item: any): number {
        const max = this.getMaxRankingNocturnasHoras();
        if (!max) return 0;
        return ((Number(item?.horas_nocturnas) || 0) / max) * 100;
    }

    getMaxRankingModulosOperadores(): number {
        if (!this.rankingModulos?.length) return 0;
        return Math.max(...this.rankingModulos.map((item) => Number(item?.operadores_asignados) || 0));
    }

    getRankingModulosPercent(item: any): number {
        const max = this.getMaxRankingModulosOperadores();
        if (!max) return 0;
        return ((Number(item?.operadores_asignados) || 0) / max) * 100;
    }

    getModuloNombre(modulo: string): string {
        return this.calendarModules.find((m) => m.key === modulo)?.label || modulo;
    }

    getNombreOperador(item: any): string {
        const nombre = String(item?.nombre || '').trim();
        const apellido = String(item?.apellido || '').trim();
        const completo = `${nombre} ${apellido}`.trim();
        if (completo) {
            return completo;
        }

        const agenteId = Number(item?.agente_id ?? item?.agente?.id);
        if (Number.isFinite(agenteId) && agenteId > 0) {
            const nombreReal = this.nombresOperadoresPorId[agenteId];
            if (nombreReal) {
                return nombreReal;
            }
            return `Sin nombre (ID ${agenteId})`;
        }

        return 'Sin nombre';
    }

    private construirNombresOperadoresPorId(agentes: Agente[] | null | undefined): Record<number, string> {
        const mapa: Record<number, string> = {};
        for (const agente of agentes || []) {
            const id = Number(agente?.id);
            if (!Number.isFinite(id) || id <= 0) {
                continue;
            }
            const nombre = String(agente?.nombre || '').trim();
            const apellido = String(agente?.apellido || '').trim();
            const completo = `${nombre} ${apellido}`.trim();
            if (completo) {
                mapa[id] = completo;
            }
        }
        return mapa;
    }

    getComparativoDiarioHorasDisplay(item: any): string {
        if (item?.total_horas_hms) {
            return item.total_horas_hms;
        }
        return this.formatHours(Number(item?.total_horas) || 0);
    }

    getComparativoHorasDisplay(item: any): string {
        if (item?.total_horas_hms) {
            return item.total_horas_hms;
        }
        return this.formatHours(this.getComparativoValue(item));
    }

    getTotalAnual(ac: any): number {
        if (!ac) return 0;
        return (ac.total_horas_extras || 0)
            + (ac.total_horas_suplementarias || 0)
            + (ac.total_horas_100 || 0)
            + (ac.total_horas_50 || 0)
            + (ac.total_horas_nocturnas || 0)
            + (ac.total_horas_25 || 0);
    }

    getComparativoValue(item: any): number {
        return Number(item?.total_horas) || 0;
    }

    prepararComparativo(data: any[]): void {
        this.comparativoOrdenado = [...(data || [])].sort((a, b) => {
            const anioA = Number(a?.anio) || 0;
            const anioB = Number(b?.anio) || 0;
            if (anioA !== anioB) {
                return anioA - anioB;
            }
            return (Number(a?.mes) || 0) - (Number(b?.mes) || 0);
        });

        this.aplicarRangoComparativo();
    }

    cambiarRangoComparativo(): void {
        this.aplicarRangoComparativo();
    }

    private aplicarRangoComparativo(): void {
        const total = this.comparativoOrdenado.length;
        const inicio = Math.max(0, total - this.comparativoRango);
        this.comparativoVisible = this.comparativoOrdenado.slice(inicio);

        if (!this.comparativoVisible.length) {
            this.comparativoMin = 0;
            this.comparativoMax = 0;
            return;
        }

        const values = this.comparativoVisible.map(item => this.getComparativoValue(item));
        let min = Math.min(...values);
        let max = Math.max(...values);

        if (min === max) {
            if (max === 0) {
                this.comparativoMin = 0;
                this.comparativoMax = 0;
                return;
            }
            if (max > 0) {
                min = 0;
                max = max * 1.1;
            } else {
                min = min * 1.1;
                max = 0;
            }
        }

        const rango = max - min;
        const padding = rango * 0.08;
        min -= padding;
        max += padding;

        if (min < 0 && values.every(v => v >= 0)) {
            min = 0;
        }

        this.comparativoMin = min;
        this.comparativoMax = max > min ? max : min;
    }

    getComparativoPlotWidth(): number {
        return this.comparativoChartWidth - this.comparativoPaddingLeft - this.comparativoPaddingRight;
    }

    getComparativoPlotHeight(): number {
        return this.comparativoChartHeight - this.comparativoPaddingTop - this.comparativoPaddingBottom;
    }

    getComparativoX(index: number): number {
        const total = this.comparativoVisible.length;
        const width = this.getComparativoPlotWidth();
        if (total <= 1) {
            return this.comparativoPaddingLeft + width / 2;
        }
        return this.comparativoPaddingLeft + (index * width) / (total - 1);
    }

    getComparativoY(value: number): number {
        const top = this.comparativoPaddingTop;
        const height = this.getComparativoPlotHeight();
        const range = this.comparativoMax - this.comparativoMin;
        if (!range) {
            return top + height;
        }
        return top + ((this.comparativoMax - value) / range) * height;
    }

    getComparativoLinePoints(): string {
        if (!this.comparativoVisible.length) {
            return '';
        }

        return this.comparativoVisible
            .map((item, index) => `${this.getComparativoX(index)},${this.getComparativoY(this.getComparativoValue(item))}`)
            .join(' ');
    }

    getComparativoAreaPoints(): string {
        if (!this.comparativoVisible.length) {
            return '';
        }

        const baseline = this.comparativoPaddingTop + this.getComparativoPlotHeight();
        const firstX = this.getComparativoX(0);
        const lastX = this.getComparativoX(this.comparativoVisible.length - 1);
        return `${firstX},${baseline} ${this.getComparativoLinePoints()} ${lastX},${baseline}`;
    }

    getComparativoTickData(): Array<{ y: number; value: number }> {
        const ticks: Array<{ y: number; value: number }> = [];
        for (let i = 0; i <= this.comparativoTicks; i++) {
            const factor = i / this.comparativoTicks;
            const value = this.comparativoMax - (this.comparativoMax - this.comparativoMin) * factor;
            ticks.push({ y: this.getComparativoY(value), value });
        }
        return ticks;
    }

    getComparativoMesCorto(item: any): string {
        return this.getNombreMes(item?.mes).slice(0, 3);
    }

    getMaxComparativo(): number {
        if (!this.comparativoVisible?.length) return 0;
        return Math.max(...this.comparativoVisible.map(item => this.getComparativoValue(item)));
    }

    getComparativoPercent(item: any): number {
        const max = this.getMaxComparativo();
        if (!max) return 0;
        return (this.getComparativoValue(item) / max) * 100;
    }

    getComparativoVariacion(item: any): number {
        return Number(item?.variacion_mes_anterior) || 0;
    }

    getComparativoVariacionReal(index: number): number {
        if (!this.comparativoVisible?.length || index <= 0) return 0;
        const actual = this.getComparativoValue(this.comparativoVisible[index]);
        const previo = this.getComparativoValue(this.comparativoVisible[index - 1]);
        return actual - previo;
    }

    getComparativoVariacionRealTexto(index: number): string {
        if (index <= 0) return 'Base';
        const variacion = this.getComparativoVariacionReal(index);
        if (!variacion) return 'Sin variación';
        return `${variacion > 0 ? '+' : ''}${this.formatHours(variacion)} vs mes anterior`;
    }

    getComparativoMetricas(): Array<{ titulo: string; valor: string }> {
        const valores = (this.comparativoVisible || []).map((item) => this.getComparativoValue(item));
        const variaciones = valores.map((_, index) => (index > 0 ? valores[index] - valores[index - 1] : 0)).slice(1);

        const subida = variaciones.length ? Math.max(0, ...variaciones) : 0;
        const bajada = variaciones.length ? Math.min(0, ...variaciones) : 0;
        const promedio = variaciones.length
            ? variaciones.reduce((acc, v) => acc + v, 0) / variaciones.length
            : 0;
        const rango = valores.length ? Math.max(...valores) - Math.min(...valores) : 0;

        return [
            { titulo: 'Mayor subida', valor: this.formatHours(subida) },
            { titulo: 'Mayor bajada', valor: this.formatHours(bajada) },
            { titulo: 'Promedio variación', valor: this.formatHours(promedio) },
            { titulo: 'Rango mensual', valor: this.formatHours(rango) }
        ];
    }

    getComparativoVariacionTexto(item: any): string {
        const variacion = this.getComparativoVariacion(item);
        if (!variacion) return 'Sin variación';
        const variacionFmt = item?.variacion_mes_anterior_hms || this.formatHours(variacion);
        return `${variacion > 0 ? '+' : ''}${variacionFmt} vs mes anterior`;
    }

    getComparativoDiarioPercent(item: any): number {
        if (!this.comparativoDiario?.length) return 0;
        const max = Math.max(...this.comparativoDiario.map((d) => Number(d?.total_horas) || 0));
        if (!max) return 0;
        return ((Number(item?.total_horas) || 0) / max) * 100;
    }

    getComparativoDiarioVisible(): any[] {
        const conDatos = (this.comparativoDiario || []).filter(
            (item) => (Number(item?.total_horas) || 0) > 0
        );
        return conDatos.length ? conDatos : (this.comparativoDiario || []);
    }

    getComparativoDiarioSinDatosCount(): number {
        const total = this.comparativoDiario?.length || 0;
        return total - this.getComparativoDiarioVisible().length;
    }

    getAcumuladoValue(item: any): number {
        return this.getTotalAnual(item);
    }

    getMetaAnualHoras(item: any): number {
        const meta = Number(item?.meta_anual_horas) || this.metaAnualDefaultHoras;
        return Math.min(meta, this.metaAnualDefaultHoras);
    }

    getMetaSemanalHoras(item: any): number {
        const meta = Number(item?.horas_semanales) || this.metaSemanalDefaultHoras;
        return Math.min(meta, this.metaSemanalDefaultHoras);
    }

    getLimiteAnualHoras(item: any): number {
        const multiplicador = Number(item?.limite_multiplicador) || this.multiplicadorLimiteAnual;
        return this.getMetaAnualHoras(item) * multiplicador;
    }

    getMetaYtdHoras(item: any): number {
        const monthFactor = Math.max(1, Math.min(12, this.selectedMonth));
        return (this.getMetaAnualHoras(item) * monthFactor) / 12;
    }

    getLimiteYtdHoras(item: any): number {
        const monthFactor = Math.max(1, Math.min(12, this.selectedMonth));
        return (this.getLimiteAnualHoras(item) * monthFactor) / 12;
    }

    getProyeccionAnualHoras(item: any): number {
        const monthFactor = Math.max(1, Math.min(12, this.selectedMonth));
        return (this.getAcumuladoValue(item) / monthFactor) * 12;
    }

    getAcumuladoCumplimientoPercent(item: any): number {
        const metaYtd = this.getMetaYtdHoras(item);
        if (!metaYtd) return 0;
        return (this.getAcumuladoValue(item) / metaYtd) * 100;
    }

    getAcumuladoCumplimientoVisual(item: any): number {
        return Math.min(this.getAcumuladoCumplimientoPercent(item), 100);
    }

    getAcumuladoCumplimientoTexto(item: any): string {
        return `${this.getAcumuladoCumplimientoPercent(item).toFixed(0)}% de meta YTD`;
    }

    getAcumuladoEstado(item: any): 'cumple' | 'riesgo' | 'exceso' {
        const actual = this.getAcumuladoValue(item);
        const metaYtd = this.getMetaYtdHoras(item);
        const limiteYtd = this.getLimiteYtdHoras(item);
        const umbralRiesgo = Number(item?.umbral_riesgo) || this.umbralRiesgo;

        if (actual <= metaYtd) {
            return 'cumple';
        }

        if (actual <= limiteYtd && actual <= metaYtd * umbralRiesgo) {
            return 'riesgo';
        }

        return 'exceso';
    }

    getAcumuladoEstadoTexto(item: any): string {
        const estado = this.getAcumuladoEstado(item);
        if (estado === 'cumple') {
            return 'Cumple';
        }
        if (estado === 'riesgo') {
            return 'En riesgo';
        }
        return 'Exceso';
    }

    getAcumuladoHorasDisplay(item: any): string {
        return this.formatHours(this.getAcumuladoValue(item));
    }

    getMetaAnualDisplay(item: any): string {
        return this.formatHours(this.getMetaAnualHoras(item));
    }

    getMetaSemanalDisplay(item: any): string {
        return this.formatHours(this.getMetaSemanalHoras(item));
    }

    getMetaYtdDisplay(item: any): string {
        return this.formatHours(this.getMetaYtdHoras(item));
    }

    getLimiteYtdDisplay(item: any): string {
        return this.formatHours(this.getLimiteYtdHoras(item));
    }

    getProyeccionAnualDisplay(item: any): string {
        return this.formatHours(this.getProyeccionAnualHoras(item));
    }

    getMaxAcumulado(): number {
        if (!this.acumuladoAnual?.length) return 0;
        return Math.max(...this.acumuladoAnual.map(item => this.getAcumuladoValue(item)));
    }

    getAcumuladoPercent(item: any): number {
        const max = this.getMaxAcumulado();
        if (!max) return 0;
        return (this.getAcumuladoValue(item) / max) * 100;
    }

    getCambiosOperador(item: any): number {
        return Number(item?.total_cambios ?? 0) || 0;
    }

    getMaxCambiosOperador(): number {
        if (!this.operadoresMasCambios?.length) return 0;
        return Math.max(...this.operadoresMasCambios.map(item => this.getCambiosOperador(item)));
    }

    getCambiosPercent(item: any): number {
        const max = this.getMaxCambiosOperador();
        if (!max) return 0;
        return (this.getCambiosOperador(item) / max) * 100;
    }

    getCambiosPercentText(item: any): string {
        const percent = this.getCambiosPercent(item);
        if (!percent) return '0%';
        return `${percent.toFixed(0)}%`;
    }

    getMaxCambiosOperadorEmpresa(): number {
        if (!this.operadoresMasCambiosEmpresa?.length) return 0;
        return Math.max(...this.operadoresMasCambiosEmpresa.map(item => this.getCambiosOperador(item)));
    }

    getCambiosPercentEmpresa(item: any): number {
        const max = this.getMaxCambiosOperadorEmpresa();
        if (!max) return 0;
        return (this.getCambiosOperador(item) / max) * 100;
    }

    getCambiosPercentTextEmpresa(item: any): string {
        const percent = this.getCambiosPercentEmpresa(item);
        if (!percent) return '0%';
        return `${percent.toFixed(0)}%`;
    }

    getTotalCambiosMes(): number {
        return (this.operadoresMasCambios || []).reduce(
            (acc, item) => acc + this.getCambiosOperador(item),
            0,
        );
    }

    getTotalCambiosEmpresaMes(): number {
        return (this.operadoresMasCambiosEmpresa || []).reduce(
            (acc, item) => acc + this.getCambiosOperador(item),
            0,
        );
    }

    getCostoMensual(): number {
        return Number(this.resumenMensual?.total_costo_mensual) || 0;
    }

    getTopOperadorCambiosNombre(): string {
        if (!this.operadoresMasCambios?.length) {
            return 'Sin datos';
        }
        return this.getNombreOperador(this.operadoresMasCambios[0]);
    }

    getTopOperadorCambiosEmpresaNombre(): string {
        if (!this.operadoresMasCambiosEmpresa?.length) {
            return 'Sin datos';
        }
        return this.getNombreOperador(this.operadoresMasCambiosEmpresa[0]);
    }

    hasMetricasOperativas(): boolean {
        return (this.metricasOperativasFilas?.length || 0) > 0;
    }

    getMaxSobretiempoOperativoMes(): number {
        if (!this.metricasOperativasFilas?.length) {
            return 0;
        }
        return Math.max(...this.metricasOperativasFilas.map((item) => Number(item?.total_sobretiempos_mes) || 0));
    }

    getSobretiempoOperativoPercent(item: DashboardMetricasOperativasFila): number {
        const max = this.getMaxSobretiempoOperativoMes();
        if (!max) {
            return 0;
        }
        return ((Number(item?.total_sobretiempos_mes) || 0) / max) * 100;
    }

    getTotalSobretiempoOperativoDisplay(): string {
        if (this.metricasOperativasTotales?.total_sobretiempos_mes_hms) {
            return this.metricasOperativasTotales.total_sobretiempos_mes_hms;
        }
        return this.formatHours(Number(this.metricasOperativasTotales?.total_sobretiempos_mes) || 0);
    }
}
