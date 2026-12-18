package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class MonthlyAffordabilityBreakdownDto {

    private String month;
    private BigDecimal eligibleIncome;
    private BigDecimal totalExpenses;
    private BigDecimal totalDebtPayments;
    private BigDecimal dti;
    private BigDecimal residual;
}
