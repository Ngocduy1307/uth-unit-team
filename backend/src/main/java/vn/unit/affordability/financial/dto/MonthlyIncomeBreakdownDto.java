package vn.unit.affordability.financial.dto;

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
public class MonthlyIncomeBreakdownDto {

    private String month;
    private BigDecimal eligibleAmount;
    private BigDecimal totalCreditAmount;
}
