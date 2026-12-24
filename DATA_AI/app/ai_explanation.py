"""M AI 03: deterministic evidence-linked rendering, never calculates or approves credit."""
from __future__ import annotations
from typing import Annotated, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, model_validator, StringConstraints

Money = Annotated[str, StringConstraints(pattern=r"^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,6})?$")]
Ratio = Annotated[str, StringConstraints(pattern=r"^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$")]
Month = Annotated[str, StringConstraints(pattern=r"^\d{4}-(?:0[1-9]|1[0-2])$")]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{1,79}$")]
class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

class IncomeMonth(StrictModel):
    month: Month
    observed_vnd: Money | None
    excluded_vnd: Money | None
    eligible_vnd: Money | None
    document_ids: list[UUID] = Field(max_length=10)
    exclusion_codes: list[Code] = Field(default_factory=list,max_length=20)

class ScenarioMonth(StrictModel):
    month: Month
    eligible_income_vnd: Money | None
    living_expenses_vnd: Money | None
    existing_debt_vnd: Money | None
    proposed_payment_vnd: Money
    residual_vnd: Money | None
    debt_service_ratio: Ratio | None
    policy_indicator: Literal["MET","EXCEPTION","REVIEW"]
    document_ids: list[UUID] = Field(max_length=10)

class Scenario(StrictModel):
    reference: str = Field(min_length=1,max_length=160)
    months: list[ScenarioMonth] = Field(min_length=6,max_length=36)

class EngineOutput(StrictModel):
    schema_version: Literal["ENGINE_OUTPUT_V1"]
    income_bridge: list[IncomeMonth] = Field(min_length=6,max_length=6)
    liability_gap_codes: list[Code] = Field(max_length=20)
    limitation_codes: list[Code] = Field(max_length=20)
    scenarios: dict[Literal["BASELINE","STRESS_1","STRESS_2"],Scenario]

    @model_validator(mode="after")
    def validate_shape(self):
        if set(self.scenarios)!={"BASELINE","STRESS_1","STRESS_2"}:
            raise ValueError("exactly three scenarios required")
        if len({row.month for row in self.income_bridge})!=6:
            raise ValueError("six distinct income months required")
        def periods(s):
            return [(m.month,m.proposed_payment_vnd) for m in s.months]
        base=periods(self.scenarios["BASELINE"])
        if len({r[0] for r in base})!=len(base) or base!=sorted(base):
            raise ValueError("scenario months must be unique and ordered")
        from decimal import Decimal
        for s in self.scenarios.values():
            if [m.month for m in s.months]!=[m for m,_ in base] or any(Decimal(m.proposed_payment_vnd)!=Decimal(v) for m,(_,v) in zip(s.months,base)):
                raise ValueError("stress scenarios must retain exact proposed payment schedule")
        for s in self.scenarios.values():
            for m in s.months:
                if m.eligible_income_vnd is None or Decimal(m.eligible_income_vnd)<=0:
                    if m.debt_service_ratio is not None or m.policy_indicator!="REVIEW":
                        raise ValueError("missing/non-positive income requires undefined ratio and REVIEW")
                if any(v is None for v in (m.eligible_income_vnd,m.living_expenses_vnd,m.existing_debt_vnd)):
                    if m.residual_vnd is not None or m.policy_indicator!="REVIEW":
                        raise ValueError("missing inputs cannot yield a favorable residual or indicator")
                if any(v is not None for v in (m.eligible_income_vnd,m.living_expenses_vnd,m.existing_debt_vnd,m.residual_vnd,m.debt_service_ratio)) and not m.document_ids:
                    raise ValueError("scenario output must reference evidence")
        for m in self.income_bridge:
            if any(v is not None for v in (m.observed_vnd,m.excluded_vnd,m.eligible_vnd)) and not m.document_ids:
                raise ValueError("income bridge values must reference evidence")
        return self

def bind_output(output: EngineOutput, bundle: dict, term: int, references: dict, output_hash: str):
    """Validate exact output bytes, scope, six-month period and schedule length."""
    from app.workflow_integration import sha256_json
    from decimal import Decimal
    data = output.model_dump(mode="json")
    # Reject inconsistent receipt inputs without recomputing Financial Engine values.
    for scenario in output.scenarios.values():
        periods = [int(row.month[:4]) * 12 + int(row.month[5:]) for row in scenario.months]
        if any(right - left != 1 for left, right in zip(periods, periods[1:])):
            raise ValueError("Scenario must cover consecutive monthly schedule periods")
        for row in scenario.months:
            if any(v is not None and Decimal(v) < 0 for v in
                   (row.living_expenses_vnd, row.existing_debt_vnd, row.proposed_payment_vnd)):
                raise ValueError("Schedule payment, debt and expense amounts cannot be negative")
    if sha256_json(data)!=output_hash:
        raise ValueError("calculation_output does not match output_sha256")
    valid_docs = {str(item["document_id"]) for item in bundle.get("evidence_documents",[])}
    if {m.month for m in output.income_bridge}!=set(bundle.get("readiness",{}).get("window_months",[])):
        raise ValueError("income bridge must match consumed six-month window")
    for row in output.income_bridge:
        if not {str(v) for v in row.document_ids}.issubset(valid_docs):
            raise ValueError("income bridge evidence outside input bundle")
    for key, sc in output.scenarios.items():
        if sc.reference!=references.get(key) or len(sc.months)!=term:
            raise ValueError("scenario reference or term differs from receipt/schedule")
        for row in sc.months:
            if not {str(v) for v in row.document_ids}.issubset(valid_docs):
                raise ValueError("scenario evidence outside input bundle")
    return data

def render_explanation(data: dict, output_hash: str):
    from app.workflow_integration import sha256_json
    if sha256_json(data)!=output_hash:
        raise ValueError("Calculation output integrity mismatch")
    output=EngineOutput.model_validate(data)
    def show(v):
        return "chưa xác định" if v is None else v
    bridge=[{"month":r.month,"text":f"Tháng {r.month}: quan sát {show(r.observed_vnd)} VND; loại trừ {show(r.excluded_vnd)} VND; thu nhập đủ điều kiện do Financial Engine cung cấp {show(r.eligible_vnd)} VND.",
             "document_ids":[str(v) for v in r.document_ids],"exclusion_codes":r.exclusion_codes} for r in output.income_bridge]
    scenarios={k:[{"month":r.month,"text":f"Thu nhập {show(r.eligible_income_vnd)} VND; chi phí {show(r.living_expenses_vnd)} VND; nợ hiện tại {show(r.existing_debt_vnd)} VND; trả nợ đề xuất {r.proposed_payment_vnd} VND; residual {show(r.residual_vnd)} VND; tỷ lệ nợ {show(r.debt_service_ratio)}; chỉ báo {r.policy_indicator}.",
                    "document_ids":[str(v) for v in r.document_ids]} for r in sc.months] for k,sc in output.scenarios.items()}
    return {"explanation_version":"TEMPLATE_V1","output_sha256":output_hash,"income_bridge":bridge,
            "scenarios":scenarios,"liability_gap_codes":output.liability_gap_codes,"limitation_codes":output.limitation_codes,
            "review_required":True,"credit_decision_made":False,"calculated_by_data_ai":False}
