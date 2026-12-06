-- CreateEnum
CREATE TYPE "DecompositionScript" AS ENUM ('SIMPLIFIED', 'TRADITIONAL');

-- CreateEnum
CREATE TYPE "CharacterStructure" AS ENUM ('ATOMIC', 'LEFT_RIGHT', 'TOP_BOTTOM', 'LEFT_MIDDLE_RIGHT', 'TOP_MIDDLE_BOTTOM', 'FULL_SURROUND', 'SURROUND_FROM_ABOVE', 'SURROUND_FROM_BELOW', 'SURROUND_FROM_LEFT', 'SURROUND_FROM_UPPER_LEFT', 'SURROUND_FROM_UPPER_RIGHT', 'SURROUND_FROM_LOWER_LEFT', 'OVERLAID');

-- CreateEnum
CREATE TYPE "ComponentRole" AS ENUM ('UNSPECIFIED', 'SEMANTIC', 'PHONETIC', 'FORM');

-- CreateTable
CREATE TABLE "Component" (
    "id" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "name" TEXT,
    "characterId" TEXT,
    "kangxiRadical" INTEGER,
    "strokeCount" INTEGER,
    "sourceRefs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verification" "VerificationStatus" NOT NULL DEFAULT 'PROVISIONAL',
    "reviewerRole" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Component_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterDecomposition" (
    "id" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "script" "DecompositionScript" NOT NULL DEFAULT 'SIMPLIFIED',
    "structure" "CharacterStructure" NOT NULL,
    "radicalId" TEXT,
    "sourceRefs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verification" "VerificationStatus" NOT NULL DEFAULT 'PROVISIONAL',
    "reviewerRole" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CharacterDecomposition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DecompositionComponent" (
    "id" TEXT NOT NULL,
    "decompositionId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "ComponentRole" NOT NULL DEFAULT 'UNSPECIFIED',

    CONSTRAINT "DecompositionComponent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Component_form_key" ON "Component"("form");

-- CreateIndex
CREATE UNIQUE INDEX "Component_characterId_key" ON "Component"("characterId");

-- CreateIndex
CREATE INDEX "Component_kangxiRadical_idx" ON "Component"("kangxiRadical");

-- CreateIndex
CREATE INDEX "CharacterDecomposition_radicalId_idx" ON "CharacterDecomposition"("radicalId");

-- CreateIndex
CREATE UNIQUE INDEX "CharacterDecomposition_characterId_script_key" ON "CharacterDecomposition"("characterId", "script");

-- CreateIndex
CREATE INDEX "DecompositionComponent_componentId_idx" ON "DecompositionComponent"("componentId");

-- CreateIndex
CREATE UNIQUE INDEX "DecompositionComponent_decompositionId_position_key" ON "DecompositionComponent"("decompositionId", "position");

-- AddForeignKey
ALTER TABLE "Component" ADD CONSTRAINT "Component_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterDecomposition" ADD CONSTRAINT "CharacterDecomposition_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterDecomposition" ADD CONSTRAINT "CharacterDecomposition_radicalId_fkey" FOREIGN KEY ("radicalId") REFERENCES "Component"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecompositionComponent" ADD CONSTRAINT "DecompositionComponent_decompositionId_fkey" FOREIGN KEY ("decompositionId") REFERENCES "CharacterDecomposition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecompositionComponent" ADD CONSTRAINT "DecompositionComponent_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Component"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity rules Prisma can't express (D-106). The service validates the same rules first and
-- explains them; these keep any other writer honest. Additive: the tables are new and empty.
ALTER TABLE "Component" ADD CONSTRAINT "Component_form_not_blank" CHECK (btrim("form") <> '');
ALTER TABLE "Component" ADD CONSTRAINT "Component_kangxiRadical_range" CHECK ("kangxiRadical" IS NULL OR "kangxiRadical" BETWEEN 1 AND 214);
ALTER TABLE "Component" ADD CONSTRAINT "Component_strokeCount_positive" CHECK ("strokeCount" IS NULL OR "strokeCount" > 0);
ALTER TABLE "DecompositionComponent" ADD CONSTRAINT "DecompositionComponent_position_nonnegative" CHECK ("position" >= 0);
