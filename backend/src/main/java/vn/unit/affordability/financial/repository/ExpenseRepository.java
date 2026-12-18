package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.Expense;

import java.util.List;
import java.util.Optional;

@Repository
public interface ExpenseRepository extends JpaRepository<Expense, String> {

    List<Expense> findByDossierIdOrderByCreatedAtAsc(String dossierId);

    Optional<Expense> findByIdAndDossierId(String id, String dossierId);

    Optional<Expense> findByIdempotencyKey(String idempotencyKey);
}
