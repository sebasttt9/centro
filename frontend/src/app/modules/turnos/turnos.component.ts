import { Component, OnInit } from '@angular/core';
import { CalendarModule } from '../../core/models/models';
import { TurnosService } from '../../core/services/turnos.service';
import { Turno } from '../../core/models/models';
import { CALENDAR_MODULES, DEFAULT_CALENDAR_MODULE } from '../../core/models/calendar-modules';
import { finalize, timeout } from 'rxjs/operators';
import { normalizeTurnoCode } from '../../shared/utils/turno-code-parser';

@Component({
    selector: 'app-turnos',
    templateUrl: './turnos.component.html',
    styleUrls: ['./turnos.component.css'],
    standalone: false
})
export class TurnosComponent implements OnInit {
    readonly calendarModules = CALENDAR_MODULES;
    readonly calendarModulesTurnos = CALENDAR_MODULES.filter(
        (module) => module.key !== 'sobretiempos' && module.key !== 'subsistencias',
    );
    selectedModuloCalendario: CalendarModule = DEFAULT_CALENDAR_MODULE;
    private turnosPorModulo: Partial<Record<CalendarModule, Turno[]>> = {};
    private turnosBase: Turno[] = [];
    turnos: Turno[] = [];
    cargando = false;
    errorCarga = '';
    editando: boolean = false;
    creando: boolean = false;
    confirmandoEliminacion: boolean = false;
    turnoAEliminarId: number | null = null;
    turnoEdit: any = {};
    nuevoTurno: any = { color: '#b3d9ff' };

    constructor(private turnosService: TurnosService) { }

    ngOnInit(): void {
        this.cargarTurnos();
    }

    onModuloChange() {
        this.cargarTurnos();
    }

    private cargarTurnos() {
        this.cargando = true;
        this.errorCarga = '';
        this.turnosService
            .getAll(this.selectedModuloCalendario)
            .pipe(
                timeout(15000),
                finalize(() => {
                    this.cargando = false;
                }),
            )
            .subscribe(data => {
                this.turnosBase = Array.isArray(data) ? [...data] : [];
                this.turnosPorModulo = this.turnosBase.reduce((acc, turno) => {
                    const modulo = (turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) as CalendarModule;
                    if (!acc[modulo]) {
                        acc[modulo] = [];
                    }
                    acc[modulo]!.push(turno);
                    return acc;
                }, {} as Partial<Record<CalendarModule, Turno[]>>);
                this.turnos = this.getTurnosPorModulo(this.selectedModuloCalendario);
            }, () => {
                this.turnos = [];
                this.turnosBase = [];
                this.turnosPorModulo = {};
                this.errorCarga = 'No se pudieron cargar los turnos para este calendario.';
            });
    }

    private getTurnosPorModulo(modulo: CalendarModule): Turno[] {
        const listaModulo = this.turnosPorModulo[modulo];
        const tieneListaModulo = Array.isArray(listaModulo) && listaModulo.length > 0;
        const turnosFuente = tieneListaModulo
            ? [...listaModulo]
            : this.turnosBase.filter((turno) => (turno.modulo_calendario || DEFAULT_CALENDAR_MODULE) === modulo);

        return turnosFuente
            .filter((turno) => modulo === 'supervisores' || normalizeTurnoCode(turno.codigo) !== 'V')
            .sort((a, b) => {
                const horaA = (a.hora || '').toString();
                const horaB = (b.hora || '').toString();
                const is24hA = /^2[0-3]:[0-5][0-9]:[0-5][0-9]$/.test(horaA) || horaA.startsWith('23') || horaA.startsWith('24');
                const is24hB = /^2[0-3]:[0-5][0-9]:[0-5][0-9]$/.test(horaB) || horaB.startsWith('23') || horaB.startsWith('24');
                if (is24hA && !is24hB) return 1;
                if (!is24hA && is24hB) return -1;
                if (is24hA && is24hB) return 0;
                const hA = parseInt((a.hora_inicio || '99:00').split(':')[0], 10);
                const hB = parseInt((b.hora_inicio || '99:00').split(':')[0], 10);
                const isMananaA = hA < 13;
                const isMananaB = hB < 13;
                if (isMananaA && !isMananaB) return -1;
                if (!isMananaA && isMananaB) return 1;
                return (a.hora_inicio || '').localeCompare(b.hora_inicio || '');
            });
    }

    getCodigoTurnoLabel(codigo: string | null | undefined): string {
        return normalizeTurnoCode(codigo) || String(codigo || '').trim().toUpperCase();
    }

    mostrarCrear() {
        this.creando = true;
        this.nuevoTurno = { color: '#b3d9ff' };
    }

    cancelarCrear() {
        this.creando = false;
    }

    crearTurno() {
        const payload = {
            codigo: normalizeTurnoCode(this.nuevoTurno.codigo),
            hora: this.nuevoTurno.hora,
            hora_inicio: this.nuevoTurno.hora_inicio,
            hora_fin: this.nuevoTurno.hora_fin,
            color: this.nuevoTurno.color,
            modulo_calendario: this.selectedModuloCalendario,
        };
        this.turnosService.create(payload).subscribe(() => {
            this.creando = false;
            this.cargarTurnos();
        });
    }

    editarTurno(turno: any) {
        this.editando = true;
        this.turnoEdit = { ...turno };
    }

    guardarTurno() {
        const payload = {
            codigo: normalizeTurnoCode(this.turnoEdit.codigo),
            hora: this.turnoEdit.hora,
            hora_inicio: this.turnoEdit.hora_inicio,
            hora_fin: this.turnoEdit.hora_fin,
            color: this.turnoEdit.color,
            modulo_calendario: this.selectedModuloCalendario,
        };
        this.turnosService.update(this.turnoEdit.id, payload).subscribe(() => {
            this.editando = false;
            this.cargarTurnos();
        });
    }

    cancelarEdicion() {
        this.editando = false;
    }

    solicitarEliminarTurno(id: number) {
        this.turnoAEliminarId = id;
        this.confirmandoEliminacion = true;
    }

    cancelarEliminarTurno() {
        this.confirmandoEliminacion = false;
        this.turnoAEliminarId = null;
    }

    confirmarEliminarTurno() {
        if (!this.turnoAEliminarId) {
            this.cancelarEliminarTurno();
            return;
        }
        this.turnosService.delete(this.turnoAEliminarId).subscribe(() => {
            this.cancelarEliminarTurno();
            this.cargarTurnos();
        });
    }

    descargarPlantillaExcel() {
        this.turnosService.downloadExcelTemplate().subscribe((blob) => {
            const url = window.URL.createObjectURL(blob as Blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'plantilla_turnos.xlsx';
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
        }, () => {
            alert('No se pudo descargar la plantilla.');
        });
    }

    onExcelFileSelected(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input.files || !input.files.length) {
            return;
        }
        const file = input.files[0];
        this.turnosService.importExcel(file).subscribe((res) => {
            alert('Importación completada');
            this.cargarTurnos();
        }, (err) => {
            alert(err?.error?.detail || 'Error al importar el archivo');
        }).add(() => {
            input.value = '';
        });
    }
}
