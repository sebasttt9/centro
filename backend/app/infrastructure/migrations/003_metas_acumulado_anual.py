from alembic import op
import sqlalchemy as sa


def upgrade():
    op.create_table(
        'metas_acumulado_anual',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('agente_id', sa.Integer(), sa.ForeignKey('agentes.id'), nullable=False),
        sa.Column('meta_anual_horas', sa.Numeric(7, 2), nullable=False),
        sa.Column('limite_multiplicador', sa.Numeric(4, 2), nullable=False, server_default='1.2'),
        sa.Column('umbral_riesgo', sa.Numeric(4, 2), nullable=False, server_default='1.1'),
        sa.Column('activo', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now()),
        sa.UniqueConstraint('agente_id', name='_meta_acumulado_agente_uc')
    )


def downgrade():
    op.drop_table('metas_acumulado_anual')
