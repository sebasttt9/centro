import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Agente, CalendarModule, Turno } from '../../core/models/models';
import { AgentesService } from '../../core/services/agentes.service';
import { Asignacion, AsignacionesService, MensualConsolidado } from '../../core/services/asignaciones.service';
import { TurnosService } from '../../core/services/turnos.service';
import { OperatorOrderService } from '../../core/services/operator-order.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { contrastTextColor } from '../../shared/color-utils';
import { normalizeTurnoCode } from '../../shared/utils/turno-code-parser';

interface ResumenMensualOperador {
    mes: number;
    turnos: number;
}

interface DiaIncompletoOperador {
    anio: number;
    mes: number;
    dia: number;
    modulo: CalendarModule;
    turnoId: number | null;
    horaDia: string;
    salidaReal: string;
}

@Component({
    selector: 'app-reportes-operador',
    templateUrl: './reportes-operador.component.html',
    styleUrls: ['./reportes-operador.component.css'],
    standalone: true,
    imports: [CommonModule, FormsModule],
})
export class ReportesOperadorComponent implements OnInit {
    readonly modulosBaseReporte: CalendarModule[] = ['bitacora', 'reclamos_en_linea', 'servicios_en_linea'];
    modulosReporte: CalendarModule[] = ['turnos', ...this.modulosBaseReporte];
    anio = new Date().getFullYear();
    mes = new Date().getMonth() + 1;
    months = Array.from({ length: 12 }, (_, i) => i + 1);
    agentes: Agente[] = [];
    turnos: Turno[] = [];
    agenteSeleccionado: Agente | null = null;
    horasAgente: Asignacion[] = [];
    diasIncompletosAgente: DiaIncompletoOperador[] = [];
    horasAgentePorModulo: Record<CalendarModule, Asignacion[]> = {
        turnos: [],
        bitacora: [],
        reclamos_en_linea: [],
        servicios_en_linea: [],
        supervisores: [],
        sobretiempos: [],
        subsistencias: [],
        vacaciones: [],
    };
    cambiosPorOperador: Record<number, number> = {};
    cargando = false;

    constructor(
        private agentesService: AgentesService,
        private asignacionesService: AsignacionesService,
        private turnosService: TurnosService,
        private operatorOrderService: OperatorOrderService,
        private dashboardService: DashboardService,
    ) { }

    ngOnInit(): void {
        this.cargarAgentes();
        this.cargarIndicadoresCambios();
        forkJoin([
            this.turnosService.getAll().pipe(catchError(() => of([] as Turno[]))),
            this.turnosService.getAll('bitacora').pipe(catchError(() => of([] as Turno[]))),
            this.turnosService.getAll('reclamos_en_linea').pipe(catchError(() => of([] as Turno[]))),
            this.turnosService.getAll('servicios_en_linea').pipe(catchError(() => of([] as Turno[]))),
            this.turnosService.getAll('supervisores').pipe(catchError(() => of([] as Turno[]))),
        ]).subscribe(([base, bitacora, reclamos, servicios, supervisores]) => {
            const merged = [...base, ...bitacora, ...reclamos, ...servicios, ...supervisores];
            const byId = new Map<number, Turno>();
            for (const turno of merged) {
                if (!turno?.id) continue;
                byId.set(turno.id, turno);
            }
            this.turnos = Array.from(byId.values());
        });
    }

    cargarAgentes(): void {
        this.agentesService.getAll().subscribe((agentes) => {
            this.agentes = this.operatorOrderService.sortAgentes(agentes || []);
        });
    }

    seleccionarOperador(agente: Agente): void {
        this.agenteSeleccionado = agente;
        this.cargarHorasAgente(agente);
    }

    limpiarSeleccionOperador(): void {
        this.agenteSeleccionado = null;
        this.horasAgente = [];
        this.diasIncompletosAgente = [];
        this.modulosReporte = ['turnos', ...this.modulosBaseReporte];
    }

    onPeriodoChange(): void {
        this.cargarIndicadoresCambios();
        if (this.agenteSeleccionado) {
            this.cargarHorasAgente(this.agenteSeleccionado);
        }
    }

    private cargarIndicadoresCambios(): void {
        this.dashboardService.getOperadoresMasCambios(this.anio).subscribe((rows) => {
            const map: Record<number, number> = {};
            for (const row of rows || []) {
                const id = Number(row?.agente_id);
                if (!Number.isFinite(id)) continue;
                map[id] = Number(row?.total_cambios || 0);
            }
            this.cambiosPorOperador = map;
        });
    }

    private getModulosReporteParaAgente(agente: Agente | null | undefined): CalendarModule[] {
        const calendarios = Array.isArray(agente?.calendarios_habilitados)
            ? agente?.calendarios_habilitados
            : [];
        const principal: CalendarModule = calendarios.includes('supervisores') ? 'supervisores' : 'turnos';
        return [principal, ...this.modulosBaseReporte];
    }

    private cargarHorasAgente(agente: Agente): void {
        const agenteId = agente.id;
        this.modulosReporte = this.getModulosReporteParaAgente(agente);
        this.cargando = true;
        const requests = this.months.map((m) =>
            this.asignacionesService
                .getMensualConsolidado(this.anio, m)
                .pipe(catchError(() => of(null as MensualConsolidado | null))),
        );
        forkJoin(requests).subscribe((results) => {
            const porModulo: Record<CalendarModule, Asignacion[]> = {
                turnos: [],
                bitacora: [],
                reclamos_en_linea: [],
                servicios_en_linea: [],
                supervisores: [],
                sobretiempos: [],
                subsistencias: [],
                vacaciones: [],
            };
            const incompletosMap = new Map<string, DiaIncompletoOperador>();
            for (const data of results || []) {
                if (!data?.horas_por_modulo) continue;
                for (const modulo of this.modulosReporte) {
                    const rows = data.horas_por_modulo?.[modulo] || [];
                    const filtradas = (rows as Asignacion[])
                        .filter((h) => Number(h.agente_id) === agenteId && Number(h.turno_id || 0) > 0)
                        .map((h) => ({ ...h, modulo_calendario: (h.modulo_calendario || modulo) as CalendarModule }));
                    porModulo[modulo].push(...filtradas);
                }

                for (const [moduloKey, rowsModulo] of Object.entries(data.horas_por_modulo)) {
                    const modulo = moduloKey as CalendarModule;
                    if (modulo === 'vacaciones' || modulo === 'sobretiempos' || modulo === 'subsistencias') {
                        continue;
                    }
                    for (const row of (rowsModulo || []) as Asignacion[]) {
                        if (Number(row.agente_id) !== agenteId || !row.subsistencia_invalida) {
                            continue;
                        }
                        const key = `${row.anio}-${row.mes}-${row.dia}-${modulo}`;
                        if (incompletosMap.has(key)) {
                            continue;
                        }
                        incompletosMap.set(key, {
                            anio: row.anio,
                            mes: row.mes,
                            dia: row.dia,
                            modulo,
                            turnoId: Number(row.turno_id || 0) > 0 ? Number(row.turno_id) : null,
                            horaDia: this.formatearHoraReporte(row.hora_inicio),
                            salidaReal: this.formatearHoraReporte(row.hora_fin),
                        });
                    }
                }
            }
            this.horasAgentePorModulo = porModulo;
            this.horasAgente = this.modulosReporte.flatMap((modulo) => this.horasAgentePorModulo[modulo] || []);
            this.diasIncompletosAgente = Array.from(incompletosMap.values()).sort(
                (a, b) => (a.mes - b.mes) || (a.dia - b.dia) || this.getModuloLabel(a.modulo).localeCompare(this.getModuloLabel(b.modulo)),
            );
            this.cargando = false;
        });
    }

    getHorasMesActual(): Asignacion[] {
        return this.horasAgente
            .filter((h) => h.mes === this.mes && Number(h.turno_id || 0) > 0)
            .sort((a, b) => (a.dia - b.dia) || this.getModuloLabel(a.modulo_calendario).localeCompare(this.getModuloLabel(b.modulo_calendario)));
    }

    private getModuloPrincipalReporte(): CalendarModule {
        return (this.modulosReporte[0] || 'turnos') as CalendarModule;
    }

    private getTurnoPrincipalMesDia(mes: number, dia: number): number | null {
        const moduloPrincipal = this.getModuloPrincipalReporte();
        const rowPrincipal = (this.horasAgentePorModulo[moduloPrincipal] || []).find(
            (row) => row.mes === mes && row.dia === dia && Number(row.turno_id || 0) > 0,
        );
        return rowPrincipal?.turno_id ?? null;
    }

    getTurnoDetalleMensual(row: Asignacion): string {
        const codigoActual = this.getTurnoCodigo(row.turno_id);
        const moduloPrincipal = this.getModuloPrincipalReporte();
        const moduloFila = (row.modulo_calendario || moduloPrincipal) as CalendarModule;
        if (moduloFila === moduloPrincipal) {
            return codigoActual;
        }
        const turnoPrincipalId = this.getTurnoPrincipalMesDia(row.mes, row.dia);
        const codigoPrincipal = this.getTurnoCodigo(turnoPrincipalId);
        if (!turnoPrincipalId || codigoPrincipal === '—') {
            return codigoActual;
        }
        if (codigoPrincipal === codigoActual) {
            return codigoActual;
        }
        return `${codigoPrincipal} + ${codigoActual}`;
    }

    getDiasIncompletosAnuales(): DiaIncompletoOperador[] {
        return this.diasIncompletosAgente;
    }

    getFechaDiaIncompleto(item: DiaIncompletoOperador): string {
        const dd = String(item.dia).padStart(2, '0');
        const mm = String(item.mes).padStart(2, '0');
        return `${dd}/${mm}/${item.anio}`;
    }

    private formatearHoraReporte(value: unknown): string {
        const raw = String(value || '').trim();
        if (!raw) {
            return '—';
        }
        return raw.length >= 5 ? raw.substring(0, 5) : raw;
    }

    getResumenAnual(): ResumenMensualOperador[] {
        const map = new Map<number, number>();
        for (let m = 1; m <= 12; m++) {
            map.set(m, 0);
        }
        for (const item of this.horasAgente) {
            if (Number(item.turno_id || 0) <= 0) continue;
            map.set(item.mes, (map.get(item.mes) || 0) + 1);
        }
        return this.months.map((m) => ({
            mes: m,
            turnos: map.get(m) || 0,
        }));
    }

    getTotalAnualTurnos(): number {
        return this.horasAgente.length;
    }

    getTotalCambiosOperador(agenteId: number | null | undefined): number {
        if (!agenteId) return 0;
        return Number(this.cambiosPorOperador[agenteId] || 0);
    }

    getResumenAnualPorModulo(): Array<{ modulo: CalendarModule; label: string; total: number }> {
        return this.modulosReporte.map((modulo) => ({
            modulo,
            label: this.getModuloLabel(modulo),
            total: (this.horasAgentePorModulo[modulo] || []).length,
        }));
    }

    getTurnoCodigo(turnoId: number | null | undefined): string {
        if (!turnoId) return '—';
        const raw = this.turnos.find((t) => t.id === turnoId)?.codigo;
        return normalizeTurnoCode(raw) || String(raw || '').trim().toUpperCase() || `#${turnoId}`;
    }

    getTurnoColor(turnoId: number | null | undefined): string {
        if (!turnoId) return '#64748b';
        return this.turnos.find((t) => t.id === turnoId)?.color || '#64748b';
    }

    getModuloLabel(modulo: string | null | undefined): string {
        switch (modulo) {
            case 'supervisores':
                return 'Supervisores';
            case 'bitacora':
                return 'Bitácora';
            case 'reclamos_en_linea':
                return 'Reclamos en Línea';
            case 'servicios_en_linea':
                return 'Servicios en Línea';
            default:
                return 'Turnos';
        }
    }

    getTextColor(bgHex: string): string {
        return contrastTextColor(bgHex);
    }

    getNombreMes(mes: number): string {
        const nombres = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        return nombres[(mes || 1) - 1] || String(mes);
    }

    getRankingMensual(): Array<{ codigo: string; total: number }> {
        const map = new Map<string, number>();
        for (const item of this.getHorasMesActual()) {
            if (Number(item.turno_id || 0) <= 0) continue;
            const codigo = this.getTurnoCodigo(item.turno_id);
            map.set(codigo, (map.get(codigo) || 0) + 1);
        }
        return Array.from(map.entries())
            .map(([codigo, total]) => ({ codigo, total }))
            .sort((a, b) => b.total - a.total);
    }

    getRankingAnual(): Array<{ codigo: string; total: number }> {
        const map = new Map<string, number>();
        for (const item of this.horasAgente) {
            if (Number(item.turno_id || 0) <= 0) continue;
            const codigo = this.getTurnoCodigo(item.turno_id);
            map.set(codigo, (map.get(codigo) || 0) + 1);
        }
        return Array.from(map.entries())
            .map(([codigo, total]) => ({ codigo, total }))
            .sort((a, b) => b.total - a.total);
    }

    private getFechaHoraGeneracionReporte(): string {
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yyyy = now.getFullYear();
        const hh = String(now.getHours()).padStart(2, '0');
        const min = String(now.getMinutes()).padStart(2, '0');
        return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    }

    private agregarSeccionExcel(rows: any[][], titulo: string, encabezados: string[], body: any[][]): void {
        rows.push([titulo]);
        rows.push(encabezados);
        if (body.length) {
            rows.push(...body);
        } else {
            rows.push(['Sin datos']);
        }
        rows.push([]);
    }

    private construirFilasExcelPagina1(nombre: string): any[][] {
        const rows: any[][] = [];
        rows.push(['REPORTE DE OPERADOR']);
        rows.push([`Operador: ${nombre}`]);
        rows.push([`Periodo: ${this.getNombreMes(this.mes)} ${this.anio}`]);
        rows.push([`Generado: ${this.getFechaHoraGeneracionReporte()}`]);
        rows.push([]);

        const bodyMensual = this.getHorasMesActual().map((row) => [
            row.dia,
            this.getModuloLabel(row.modulo_calendario),
            this.getTurnoDetalleMensual(row),
        ]);
        this.agregarSeccionExcel(
            rows,
            'DETALLE MENSUAL',
            ['Día', 'Módulo', 'Turno (normal + módulo)'],
            bodyMensual,
        );

        const bodyResumenAnual = this.getResumenAnual().map((row) => [
            this.getNombreMes(row.mes),
            row.turnos,
        ]);
        this.agregarSeccionExcel(
            rows,
            'RESUMEN ANUAL',
            ['Mes', 'Turnos'],
            bodyResumenAnual,
        );

        const bodyAnualModulo = this.getResumenAnualPorModulo().map((row) => [
            row.label,
            row.total,
        ]);
        this.agregarSeccionExcel(
            rows,
            'TOTAL ANUAL POR MÓDULO',
            ['Módulo', 'Turnos'],
            bodyAnualModulo,
        );

        return rows;
    }

    private construirFilasExcelPagina2(): any[][] {
        const rows: any[][] = [];

        const bodyRankingMensual = this.getRankingMensual().map((row, idx) => [
            idx + 1,
            row.codigo,
            row.total,
        ]);
        this.agregarSeccionExcel(
            rows,
            'RANKING MENSUAL DE TURNOS',
            ['#', 'Turno', 'Total'],
            bodyRankingMensual,
        );

        const bodyRankingAnual = this.getRankingAnual().map((row, idx) => [
            idx + 1,
            row.codigo,
            row.total,
        ]);
        this.agregarSeccionExcel(
            rows,
            'RANKING ANUAL DE TURNOS',
            ['#', 'Turno', 'Total'],
            bodyRankingAnual,
        );

        const bodyIncompletos = this.getDiasIncompletosAnuales().map((row) => [
            this.getFechaDiaIncompleto(row),
            this.getModuloLabel(row.modulo),
            this.getTurnoCodigo(row.turnoId),
            row.horaDia,
            row.salidaReal,
        ]);
        this.agregarSeccionExcel(
            rows,
            'DÍAS INCOMPLETOS',
            ['Fecha', 'Módulo', 'Turno', 'Hora del día', 'Salida real'],
            bodyIncompletos,
        );

        return rows;
    }

    private configurarColumnasExcel(ws: any, widths: number[]): void {
        ws['!cols'] = widths.map((wch) => ({ wch }));
    }

    async exportarExcel(): Promise<void> {
        if (!this.agenteSeleccionado) return;
        const [xlsxModule, fileSaverModule] = await Promise.all([
            import('xlsx'),
            import('file-saver'),
        ]);
        const XLSX = xlsxModule;
        const saveAs = (fileSaverModule as any).saveAs as (data: Blob, filename: string) => void;
        const nombre = `${this.agenteSeleccionado.nombre} ${this.agenteSeleccionado.apellido || ''}`.trim();

        const wb = XLSX.utils.book_new();
        const pagina1Rows = this.construirFilasExcelPagina1(nombre);
        const pagina2Rows = this.construirFilasExcelPagina2();

        const wsPagina1 = XLSX.utils.aoa_to_sheet(pagina1Rows);
        this.configurarColumnasExcel(wsPagina1, [16, 32, 42, 18, 18]);
        const wsPagina2 = XLSX.utils.aoa_to_sheet(pagina2Rows);
        this.configurarColumnasExcel(wsPagina2, [16, 30, 24, 18, 18]);

        XLSX.utils.book_append_sheet(wb, wsPagina1, 'Página 1');
        XLSX.utils.book_append_sheet(wb, wsPagina2, 'Página 2');

        const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        saveAs(new Blob([buffer], { type: 'application/octet-stream' }), `reporte-operador-${nombre}-${this.anio}.xlsx`);
    }

    async exportarPdf(): Promise<void> {
        if (!this.agenteSeleccionado) return;
        const [{ jsPDF }, autoTableModule] = await Promise.all([
            import('jspdf'),
            import('jspdf-autotable'),
        ]);
        const autoTable = (autoTableModule as any).default;
        const nombre = `${this.agenteSeleccionado.nombre} ${this.agenteSeleccionado.apellido || ''}`.trim();
        const generado = this.getFechaHoraGeneracionReporte();
        const doc = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });
        const marginLeft = 40;

        const drawHeader = (): number => {
            doc.setFontSize(16);
            doc.setTextColor(15, 23, 42);
            doc.text('Reporte de Operador', marginLeft, 38);

            doc.setFontSize(11);
            doc.setTextColor(71, 85, 105);
            doc.text(`${nombre} · Año ${this.anio} · Mes ${this.getNombreMes(this.mes)}`, marginLeft, 56);

            return 76;
        };

        const drawSectionTitle = (title: string, y: number): number => {
            doc.setFontSize(11);
            doc.setTextColor(30, 41, 59);
            doc.text(title, marginLeft, y);
            return y + 6;
        };

        const tableStyleBase = {
            margin: { left: marginLeft, right: 40 },
            styles: {
                fontSize: 9,
                cellPadding: 4,
                lineColor: [226, 232, 240],
                lineWidth: 0.4,
                textColor: [15, 23, 42],
            },
            headStyles: {
                fillColor: [15, 23, 42],
                textColor: 255,
                fontStyle: 'bold' as const,
            },
            alternateRowStyles: {
                fillColor: [248, 250, 252],
            },
            theme: 'grid' as const,
        };

        // Página 1: Detalle mensual + Resumen anual + Total anual por módulo
        let cursorY = drawHeader();
        cursorY = drawSectionTitle('Detalle mensual', cursorY);

        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Día', 'Módulo', 'Turno']],
            body: this.getHorasMesActual().map((r) => [String(r.dia), this.getModuloLabel(r.modulo_calendario), this.getTurnoDetalleMensual(r)]),
            columnStyles: {
                0: { cellWidth: 56 },
                1: { cellWidth: 170 },
                2: { cellWidth: 270 },
            },
        });

        cursorY = (doc as any).lastAutoTable.finalY + 20;
        cursorY = drawSectionTitle('Resumen anual', cursorY);
        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Mes', 'Turnos']],
            body: this.getResumenAnual().map((r) => [this.getNombreMes(r.mes), String(r.turnos)]),
            columnStyles: {
                0: { cellWidth: 240 },
                1: { cellWidth: 90 },
            },
        });

        cursorY = (doc as any).lastAutoTable.finalY + 20;
        cursorY = drawSectionTitle('Total anual por módulo', cursorY);
        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Módulo', 'Turnos']],
            body: this.getResumenAnualPorModulo().map((r) => [r.label, String(r.total)]),
            columnStyles: {
                0: { cellWidth: 240 },
                1: { cellWidth: 90 },
            },
        });

        // Página 2: Rankings + Días incompletos
        doc.addPage();
        cursorY = drawHeader();
        cursorY = drawSectionTitle('Ranking mensual de turnos', cursorY);

        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Ranking mensual', 'Total']],
            body: this.getRankingMensual().map((r) => [r.codigo, String(r.total)]),
            columnStyles: {
                0: { cellWidth: 240 },
                1: { cellWidth: 90 },
            },
        });

        cursorY = (doc as any).lastAutoTable.finalY + 20;
        cursorY = drawSectionTitle('Ranking anual de turnos', cursorY);
        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Ranking anual', 'Total']],
            body: this.getRankingAnual().map((r) => [r.codigo, String(r.total)]),
            columnStyles: {
                0: { cellWidth: 240 },
                1: { cellWidth: 90 },
            },
        });

        cursorY = (doc as any).lastAutoTable.finalY + 20;
        cursorY = drawSectionTitle('Días incompletos', cursorY);
        autoTable(doc, {
            ...tableStyleBase,
            startY: cursorY,
            head: [['Fecha', 'Módulo', 'Turno', 'Hora del día', 'Salida real']],
            body: this.getDiasIncompletosAnuales().map((r) => [
                this.getFechaDiaIncompleto(r),
                this.getModuloLabel(r.modulo),
                this.getTurnoCodigo(r.turnoId),
                r.horaDia,
                r.salidaReal,
            ]),
            columnStyles: {
                0: { cellWidth: 76 },
                1: { cellWidth: 140 },
                2: { cellWidth: 95 },
                3: { cellWidth: 86 },
                4: { cellWidth: 86 },
            },
        });

        const totalPaginas = doc.getNumberOfPages();
        for (let i = 1; i <= totalPaginas; i++) {
            doc.setPage(i);
            doc.setFontSize(11);
            doc.setTextColor(71, 85, 105);
            doc.text(`Página ${i} de ${totalPaginas}`, 555, 56, { align: 'right' });
            doc.setFontSize(8);
            doc.setTextColor(148, 163, 184);
            doc.text(`Generado: ${generado}`, marginLeft, 822);
            doc.text(`Página ${i} de ${totalPaginas}`, 555, 822, { align: 'right' });
        }

        doc.save(`reporte-operador-${nombre}-${this.anio}.pdf`);
    }
}
