import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';

import { FormsModule } from '@angular/forms';
import { FranjasHorariasService, FranjaHorariaCreate } from '../../core/services/franjas-horarias.service';
import { FranjaHoraria } from '../../core/models/models';

interface FranjaForm {
    nombre: string;
    hora_inicio: string;
    hora_fin: string;
    orden: number;
    activo: boolean;
}

@Component({
    selector: 'app-calculo-horas',
    standalone: true,
    imports: [CommonModule, FormsModule],
    templateUrl: './calculo-horas.component.html',
    styleUrls: ['./calculo-horas.component.css']
})
export class CalculoHorasComponent implements OnInit {

    franjas: FranjaHoraria[] = [];
    cargando = false;
    guardando = false;
    error = '';
    exito = '';

    // Formulario de creación
    mostrarFormCrear = false;
    formCrear: FranjaForm = this.formVacio();

    // Edición inline
    editandoId: number | null = null;


    formEditar: FranjaForm = this.formVacio();

    // Confirmación borrar
    confirmarBorrarId: number | null = null;

    constructor(private franjasService: FranjasHorariasService) { }

    ngOnInit(): void {
        this.cargarFranjas();
    }

    cargarFranjas(): void {
        this.cargando = true;
        this.error = '';
        this.franjasService.getAll(false).subscribe({
            next: (data) => {
                this.franjas = [...data].sort((a, b) => a.orden - b.orden);
                this.cargando = false;
            },
            error: (err) => {
                this.error = `Error al cargar franjas: ${err?.error?.detail ?? err.message}`;
                this.cargando = false;
            },
        });
    }

    abrirFormCrear(): void {
        this.formCrear = this.formVacio();
        this.formCrear.orden = this.franjas.length > 0
            ? Math.max(...this.franjas.map(f => f.orden)) + 1
            : 1;
        this.mostrarFormCrear = true;
        this.editandoId = null;
        this.limpiarMensajes();
    }

    cancelarCrear(): void {
        this.mostrarFormCrear = false;
        this.formCrear = this.formVacio();
    }

    crearFranja(): void {
        if (!this.validarForm(this.formCrear)) return;
        this.guardando = true;
        const payload: FranjaHorariaCreate = {
            nombre: this.formCrear.nombre.trim(),
            hora_inicio: this.formCrear.hora_inicio + ':00',
            hora_fin: this.formCrear.hora_fin + ':00',
            orden: this.formCrear.orden,
            activo: this.formCrear.activo,
        };
        this.franjasService.create(payload).subscribe({
            next: () => {
                this.guardando = false;
                this.mostrarFormCrear = false;
                this.exito = 'Franja creada correctamente.';
                this.cargarFranjas();
                this.limpiarExitoTras(3000);
            },
            error: (err) => {
                this.guardando = false;
                this.error = `Error al crear: ${err?.error?.detail ?? err.message}`;
            },
        });
    }

    iniciarEdicion(franja: FranjaHoraria): void {
        this.editandoId = franja.id;
        this.formEditar = {
            nombre: franja.nombre,
            hora_inicio: franja.hora_inicio.substring(0, 5),  // "HH:MM"
            hora_fin: franja.hora_fin.substring(0, 5),
            orden: franja.orden,
            activo: franja.activo,
        };
        this.mostrarFormCrear = false;
        this.limpiarMensajes();
    }

    cancelarEdicion(): void {
        this.editandoId = null;
    }

    guardarEdicion(id: number): void {
        if (!this.validarForm(this.formEditar)) return;
        this.guardando = true;
        this.franjasService.update(id, {
            nombre: this.formEditar.nombre.trim(),
            hora_inicio: this.formEditar.hora_inicio + ':00',
            hora_fin: this.formEditar.hora_fin + ':00',
            orden: this.formEditar.orden,
            activo: this.formEditar.activo,
        }).subscribe({
            next: () => {
                this.guardando = false;
                this.editandoId = null;
                this.exito = 'Franja actualizada correctamente.';
                this.cargarFranjas();
                this.limpiarExitoTras(3000);
            },
            error: (err) => {
                this.guardando = false;
                this.error = `Error al actualizar: ${err?.error?.detail ?? err.message}`;
            },
        });
    }

    toggleActivo(franja: FranjaHoraria): void {
        this.franjasService.update(franja.id, { activo: !franja.activo }).subscribe({
            next: () => this.cargarFranjas(),
            error: (err) => {
                this.error = `Error: ${err?.error?.detail ?? err.message}`;
            },
        });
    }

    pedirConfirmacionBorrar(id: number): void {
        this.confirmarBorrarId = id;
        this.limpiarMensajes();
    }

    cancelarBorrar(): void {
        this.confirmarBorrarId = null;
    }

    confirmarBorrar(id: number): void {
        this.franjasService.delete(id).subscribe({
            next: () => {
                this.confirmarBorrarId = null;
                this.exito = 'Franja eliminada.';
                this.cargarFranjas();
                this.limpiarExitoTras(3000);
            },
            error: (err) => {
                this.confirmarBorrarId = null;
                this.error = `Error al eliminar: ${err?.error?.detail ?? err.message}`;
            },
        });
    }

    formatHora(hms: string): string {
        return hms?.substring(0, 5) ?? '—';
    }

    private validarForm(form: FranjaForm): boolean {
        if (!form.nombre?.trim()) {
            this.error = 'El nombre es obligatorio.';
            return false;
        }
        if (!form.hora_inicio || !form.hora_fin) {
            this.error = 'Hora inicio y fin son obligatorias.';
            return false;
        }
        if (form.orden < 1) {
            this.error = 'El orden debe ser mayor a 0.';
            return false;
        }
        this.error = '';
        return true;
    }

    private formVacio(): FranjaForm {
        return { nombre: '', hora_inicio: '', hora_fin: '', orden: 1, activo: true };
    }

    private limpiarMensajes(): void {
        this.error = '';
        this.exito = '';
    }

    private limpiarExitoTras(ms: number): void {
        setTimeout(() => this.exito = '', ms);
    }
}
