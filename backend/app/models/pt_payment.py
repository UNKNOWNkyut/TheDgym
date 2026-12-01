"""
Immutable Personal Training (PT) Payment Ledger Model.
Preserves confirmed PT payment revenue and trainer earnings even if a Member, User, or PTSession is deleted.
"""
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, text
from sqlalchemy.orm import relationship

from app.database import Base


class PTPayment(Base):
    __tablename__ = "pt_payments"
    __table_args__ = (
        Index(
            "uq_pt_payments_payment_reference_nonempty",
            "payment_reference",
            unique=True,
            sqlite_where=text("payment_reference IS NOT NULL AND payment_reference != ''"),
            postgresql_where=text("payment_reference IS NOT NULL AND payment_reference != ''"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)

    pt_session_id = Column(Integer, ForeignKey("pt_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="SET NULL"), nullable=True, index=True)
    trainer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    # Immutable audit snapshots preserved across entity deletion
    payer_name_snapshot = Column(String(255), nullable=False)
    member_code_snapshot = Column(String(32), nullable=True)
    trainer_name_snapshot = Column(String(255), nullable=True)
    package_id = Column(String(64), nullable=False)
    package_name_snapshot = Column(String(150), nullable=False)

    paid_amount = Column(Numeric(10, 2), nullable=False)
    payment_method = Column(String(32), nullable=False, default="other")
    payment_reference = Column(String(100), nullable=False)
    notes = Column(Text, nullable=True)

    paid_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    # Optional relationships for live display
    pt_session = relationship("PTSession", foreign_keys=[pt_session_id], lazy="selectin")
    member = relationship("Member", foreign_keys=[member_id], lazy="selectin")
    trainer = relationship("User", foreign_keys=[trainer_id], lazy="selectin")

    def __repr__(self) -> str:
        return (
            f"<PTPayment(id={self.id}, trainer_id={self.trainer_id}, "
            f"amount={self.paid_amount}, ref={self.payment_reference})>"
        )
