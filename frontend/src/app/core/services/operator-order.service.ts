import { Injectable } from '@angular/core';
import { Agente } from '../models/models';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class OperatorOrderService {
    private readonly baseKey = 'operadores_disponibles_order_v1';
    constructor(private authService: AuthService) {}

    getOrderIds(): number[] {
        try {
            const raw = localStorage.getItem(this.getStorageKey());
            if (!raw) {
                return [];
            }
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                return [];
            }
            return parsed.filter((item) => Number.isInteger(item));
        } catch {
            return [];
        }
    }

    setOrderIds(ids: number[]): void {
        const unique = Array.from(new Set(ids.filter((item) => Number.isInteger(item))));
        localStorage.setItem(this.getStorageKey(), JSON.stringify(unique));
    }

    sortAgentes(agentes: Agente[]): Agente[] {
        const orderIds = this.getOrderIds();
        const getOrderIndex = (id: number) => {
            const idx = orderIds.indexOf(id);
            return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
        };

        return [...agentes].sort((a, b) => {
            const ia = getOrderIndex(a.id);
            const ib = getOrderIndex(b.id);
            if (ia !== ib) {
                return ia - ib;
            }
            const na = `${a.nombre} ${a.apellido || ''}`.trim().toLowerCase();
            const nb = `${b.nombre} ${b.apellido || ''}`.trim().toLowerCase();
            return na.localeCompare(nb);
        });
    }

    private getStorageKey(): string {
        const userKey = this.getCurrentUserKey();
        return `${this.baseKey}_${userKey}`;
    }

    private getCurrentUserKey(): string {
        return this.authService.getSessionUserKey();
    }
}
