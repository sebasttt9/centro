from alembic import op
import sqlalchemy as sa


def upgrade():
    op.add_column(
        'horas_mensuales',
        sa.Column('subsistencia_invalida', sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade():
    op.drop_column('horas_mensuales', 'subsistencia_invalida')
